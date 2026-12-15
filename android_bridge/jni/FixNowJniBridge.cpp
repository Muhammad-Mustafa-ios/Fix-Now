#include <jni.h>
#include <sstream>
#include <string>
#include <vector>

#include "FixNowEngine.hpp"

using namespace fixnow;

namespace {

ServiceCategory parseCat(const std::string& s) {
    if (s == "plumbing") return ServiceCategory::Plumbing;
    if (s == "appliance") return ServiceCategory::Appliance;
    if (s == "carpentry") return ServiceCategory::Carpentry;
    return ServiceCategory::Electrical;
}

AvailabilityStatus parseAvail(const std::string& s) {
    if (s == "online") return AvailabilityStatus::Online;
    if (s == "busy") return AvailabilityStatus::Busy;
    return AvailabilityStatus::Offline;
}

VerificationStatus parseVerif(const std::string& s) {
    if (s == "verified") return VerificationStatus::Verified;
    if (s == "rejected") return VerificationStatus::Rejected;
    if (s == "suspended") return VerificationStatus::Suspended;
    return VerificationStatus::Pending;
}

std::vector<std::string> splitLine(const std::string& str, char delim) {
    std::vector<std::string> out;
    std::stringstream ss(str);
    std::string item;
    while (std::getline(ss, item, delim)) {
        out.push_back(item);
    }
    if (!str.empty() && str.back() == delim) {
        out.push_back("");
    }
    return out;
}

std::vector<std::string> splitNonEmpty(const std::string& str, char delim) {
    std::vector<std::string> out;
    std::stringstream ss(str);
    std::string item;
    while (std::getline(ss, item, delim)) {
        if (!item.empty()) out.push_back(item);
    }
    return out;
}

std::string escapeJson(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        if (c == '"') out += "\\\"";
        else if (c == '\\') out += "\\\\";
        else if (c == '\n') out += "\\n";
        else if (c == '\r') out += "\\r";
        else out += c;
    }
    return out;
}

} // namespace

extern "C" JNIEXPORT jstring JNICALL
Java_pk_fixnow_app_FixNowDsaPlugin_nativeMatchTechnicians(
    JNIEnv* env,
    jobject /* this */,
    jstring jCategory,
    jstring jProblemName,
    jstring jArea,
    jint jBaseFeePKR,
    jstring jTechniciansTable
) {
    const char* cCat = env->GetStringUTFChars(jCategory, nullptr);
    const char* cProb = env->GetStringUTFChars(jProblemName, nullptr);
    const char* cArea = env->GetStringUTFChars(jArea, nullptr);
    const char* cTable = env->GetStringUTFChars(jTechniciansTable, nullptr);

    std::string catStr = cCat ? cCat : "electrical";
    std::string probStr = cProb ? cProb : "";
    std::string areaStr = cArea ? cArea : "";
    std::string tableStr = cTable ? cTable : "";

    if (cCat) env->ReleaseStringUTFChars(jCategory, cCat);
    if (cProb) env->ReleaseStringUTFChars(jProblemName, cProb);
    if (cArea) env->ReleaseStringUTFChars(jArea, cArea);
    if (cTable) env->ReleaseStringUTFChars(jTechniciansTable, cTable);

    FixNowEngine engine;
    std::istringstream stream(tableStr);
    std::string line;
    while (std::getline(stream, line)) {
        if (line.empty()) continue;
        auto f = splitLine(line, '|');
        if (f.size() < 10) continue;

        Technician tech;
        tech.id = f[0];
        tech.fullName = f[1];
        tech.area = f[2];
        for (const std::string& cs : splitNonEmpty(f[3], ',')) {
            tech.categories.push_back(parseCat(cs));
        }
        tech.skills = splitNonEmpty(f[4], ',');
        try { tech.hourlyRatePKR = std::stoi(f[5]); } catch (...) { tech.hourlyRatePKR = 1200; }
        tech.availability = parseAvail(f[6]);
        tech.verificationStatus = parseVerif(f[7]);
        try { tech.reliabilityScore = std::stoi(f[8]); } catch (...) { tech.reliabilityScore = 85; }
        try { tech.rating = std::stod(f[9]); } catch (...) { tech.rating = 0.0; }

        engine.registerTechnician(tech);
    }

    auto ranked = engine.rankEligibleTechnicians(
        parseCat(catStr),
        probStr,
        areaStr,
        static_cast<int>(jBaseFeePKR)
    );

    std::ostringstream json;
    json << "{\"candidates\":[";
    for (std::size_t i = 0; i < ranked.size(); ++i) {
        const auto& c = ranked[i];
        if (i > 0) json << ",";
        json << "{"
             << "\"technicianId\":\"" << escapeJson(c.technicianId) << "\","
             << "\"technicianName\":\"" << escapeJson(c.technicianName) << "\","
             << "\"area\":\"" << escapeJson(c.area) << "\","
             << "\"hourlyRate\":" << c.hourlyRatePKR << ","
             << "\"rating\":" << c.rating << ","
             << "\"skillScore\":" << c.skillScore << ","
             << "\"areaScore\":" << c.areaScore << ","
             << "\"reliabilityScore\":" << c.reliabilityScore << ","
             << "\"priceScore\":" << c.priceScore << ","
             << "\"totalScore\":" << c.totalScore << ","
             << "\"distanceKm\":" << c.distanceKm
             << "}";
    }
    json << "],\"engineSource\":\"cpp_dsa_engine\"}";

    return env->NewStringUTF(json.str().c_str());
}
