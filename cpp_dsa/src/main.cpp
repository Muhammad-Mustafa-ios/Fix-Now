#include "FixNowEngine.hpp"

#include <iostream>
#include <sstream>
#include <string>
#include <vector>

using namespace fixnow;

static ServiceCategory parseCategory(const std::string& s) {
    if (s == "plumbing") return ServiceCategory::Plumbing;
    if (s == "appliance") return ServiceCategory::Appliance;
    if (s == "carpentry") return ServiceCategory::Carpentry;
    return ServiceCategory::Electrical;
}

static AvailabilityStatus parseAvailability(const std::string& s) {
    if (s == "online") return AvailabilityStatus::Online;
    if (s == "busy") return AvailabilityStatus::Busy;
    return AvailabilityStatus::Offline;
}

static VerificationStatus parseVerification(const std::string& s) {
    if (s == "verified") return VerificationStatus::Verified;
    if (s == "rejected") return VerificationStatus::Rejected;
    if (s == "suspended") return VerificationStatus::Suspended;
    return VerificationStatus::Pending;
}

static std::vector<std::string> splitDelim(const std::string& input, char delim) {
    std::vector<std::string> out;
    std::stringstream ss(input);
    std::string item;
    while (std::getline(ss, item, delim)) {
        if (!item.empty()) {
            out.push_back(item);
        }
    }
    return out;
}

static std::vector<std::string> splitFieldsKeepEmpty(const std::string& input, char delim) {
    std::vector<std::string> out;
    std::stringstream ss(input);
    std::string item;
    while (std::getline(ss, item, delim)) {
        out.push_back(item);
    }
    if (!input.empty() && input.back() == delim) {
        out.push_back("");
    }
    return out;
}

static std::string escapeJson(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        if (c == '"') out += "\\\"";
        else if (c == '\\') out += "\\\\";
        else if (c == '\n') out += "\\n";
        else if (c == '\r') out += "\\r";
        else if (c == '\t') out += "\\t";
        else out += c;
    }
    return out;
}

static void printCandidatesJson(const std::vector<MatchingCandidate>& candidates) {
    std::cout << "{\"candidates\":[";
    for (std::size_t i = 0; i < candidates.size(); ++i) {
        const auto& c = candidates[i];
        if (i > 0) std::cout << ",";
        std::cout << "{"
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
    std::cout << "]}\n";
}

static void seedPakistaniDemoTechnicians(FixNowEngine& engine) {
    Technician t1;
    t1.id = "tech-201";
    t1.fullName = "Tariq Mehmood";
    t1.area = "DHA Phase 5, Lahore";
    t1.categories = {ServiceCategory::Plumbing};
    t1.skills = {"Water Leakage", "Pipe Replacement", "Plumbing Repair", "Tank & Valve Service"};
    t1.experienceYears = 8;
    t1.hourlyRatePKR = 1500;
    t1.availability = AvailabilityStatus::Online;
    t1.verificationStatus = VerificationStatus::Verified;
    t1.reliabilityScore = 97;
    t1.completedJobsCount = 142;
    t1.rating = 4.9;

    Technician t2;
    t2.id = "tech-202";
    t2.fullName = "Kamran Qureshi";
    t2.area = "F-10 Markaz, Islamabad";
    t2.categories = {ServiceCategory::Electrical, ServiceCategory::Appliance};
    t2.skills = {"Electrician", "Wiring Faults", "Switch Repair", "UPS & Inverter Setup", "AC General Service"};
    t2.experienceYears = 10;
    t2.hourlyRatePKR = 1400;
    t2.availability = AvailabilityStatus::Online;
    t2.verificationStatus = VerificationStatus::Verified;
    t2.reliabilityScore = 95;
    t2.completedJobsCount = 218;
    t2.rating = 4.9;

    Technician t3;
    t3.id = "tech-203";
    t3.fullName = "Bilal Ahmed";
    t3.area = "Gulberg III, Lahore";
    t3.categories = {ServiceCategory::Carpentry, ServiceCategory::Appliance, ServiceCategory::Plumbing};
    t3.skills = {"Door & Lock Repair", "Cabinet & Hinge Fix", "Wall Mounting & Drilling", "Geyser Repair", "Water Motor Service", "Plumbing Repair", "Pipe Replacement"};
    t3.experienceYears = 6;
    t3.hourlyRatePKR = 1200;
    t3.availability = AvailabilityStatus::Online;
    t3.verificationStatus = VerificationStatus::Verified;
    t3.reliabilityScore = 92;
    t3.completedJobsCount = 84;
    t3.rating = 4.8;

    Technician t4;
    t4.id = "tech-204";
    t4.fullName = "Usman Farooq";
    t4.area = "Clifton Block 5, Karachi";
    t4.categories = {ServiceCategory::Electrical};
    t4.skills = {"Electrician", "Wiring Faults", "UPS & Inverter Setup"};
    t4.experienceYears = 4;
    t4.hourlyRatePKR = 1300;
    t4.availability = AvailabilityStatus::Offline;
    t4.verificationStatus = VerificationStatus::Pending;
    t4.reliabilityScore = 86;

    engine.registerTechnician(t1);
    engine.registerTechnician(t2);
    engine.registerTechnician(t3);
    engine.registerTechnician(t4);
}

int main(int argc, char* argv[]) {
    FixNowEngine engine;

    // Live stdin bridge mode for Node/Express backend integration:
    // Line 1: category|problemName|requestArea|baseVisitFeePKR
    // Lines 2..N: id|fullName|area|categoriesCsv|skillsCsv|hourlyRate|availability|verificationStatus|reliabilityScore|rating
    if (argc >= 2 && std::string(argv[1]) == "--match-stdin") {
        std::string headerLine;
        if (!std::getline(std::cin, headerLine) || headerLine.empty()) {
            std::cerr << "Missing request header on stdin\n";
            return 1;
        }
        auto reqFields = splitFieldsKeepEmpty(headerLine, '|');
        if (reqFields.size() < 4) {
            std::cerr << "Invalid request header format\n";
            return 1;
        }

        ServiceCategory cat = parseCategory(reqFields[0]);
        std::string problemName = reqFields[1];
        std::string requestArea = reqFields[2];
        int baseFee = 1200;
        try {
            baseFee = std::stoi(reqFields[3]);
        } catch (...) {
            baseFee = 1200;
        }

        std::string techLine;
        while (std::getline(std::cin, techLine)) {
            if (techLine.empty()) continue;
            auto f = splitFieldsKeepEmpty(techLine, '|');
            if (f.size() < 10) continue;

            Technician tech;
            tech.id = f[0];
            tech.fullName = f[1];
            tech.area = f[2];
            for (const std::string& catStr : splitDelim(f[3], ',')) {
                tech.categories.push_back(parseCategory(catStr));
            }
            tech.skills = splitDelim(f[4], ',');
            try { tech.hourlyRatePKR = std::stoi(f[5]); } catch (...) { tech.hourlyRatePKR = 1200; }
            tech.availability = parseAvailability(f[6]);
            tech.verificationStatus = parseVerification(f[7]);
            try { tech.reliabilityScore = std::stoi(f[8]); } catch (...) { tech.reliabilityScore = 85; }
            try { tech.rating = std::stod(f[9]); } catch (...) { tech.rating = 0.0; }

            engine.registerTechnician(tech);
        }

        auto ranked = engine.rankEligibleTechnicians(cat, problemName, requestArea, baseFee);
        printCandidatesJson(ranked);
        return 0;
    }

    seedPakistaniDemoTechnicians(engine);

    if (argc >= 6 && std::string(argv[1]) == "--match") {
        ServiceCategory cat = parseCategory(argv[2]);
        std::string problemName = argv[3];
        std::string area = argv[4];
        int baseFee = std::stoi(argv[5]);
        auto ranked = engine.rankEligibleTechnicians(cat, problemName, area, baseFee);
        printCandidatesJson(ranked);
        return 0;
    }

    std::cout << "=== FixNow C++ DSA Engine Demonstration ===\n\n";

    double lahoreDist = engine.areaGraph().shortestDistanceKm("DHA Phase 5, Lahore", "Model Town, Lahore");
    double twinCityDist = engine.areaGraph().shortestDistanceKm("F-10 Markaz, Islamabad", "Bahria Town, Islamabad");
    std::cout << "[AreaGraph Dijkstra] DHA Phase 5 -> Model Town (Lahore): " << lahoreDist << " km\n";
    std::cout << "[AreaGraph Dijkstra] F-10 Markaz -> Bahria Town (Islamabad): " << twinCityDist << " km\n\n";

    ServiceRequest normalReq;
    normalReq.id = "REQ-5001";
    normalReq.customerId = "cust-101";
    normalReq.customerName = "Hamza Tariq";
    normalReq.category = ServiceCategory::Electrical;
    normalReq.problemId = "elec-switch";
    normalReq.problemName = "Switch Repair";
    normalReq.area = "F-10 Markaz, Islamabad";
    normalReq.baseVisitFeePKR = 1000;
    normalReq.urgency = UrgencyLevel::Normal;
    normalReq.createdAtEpoch = 100;
    engine.submitServiceRequest(normalReq);

    ServiceRequest urgentReq;
    urgentReq.id = "REQ-5002";
    urgentReq.customerId = "cust-102";
    urgentReq.customerName = "Ayesha Siddiqui";
    urgentReq.category = ServiceCategory::Plumbing;
    urgentReq.problemId = "plumb-pipe";
    urgentReq.problemName = "Pipe Replacement";
    urgentReq.area = "DHA Phase 5, Lahore";
    urgentReq.baseVisitFeePKR = 1500;
    urgentReq.urgency = UrgencyLevel::Urgent;
    urgentReq.createdAtEpoch = 200;
    engine.submitServiceRequest(urgentReq);

    auto pop1 = engine.popNextRequestAndDispatch(300);
    std::cout << "[PriorityQueue Dequeue #1] " << pop1.message << "\n";

    auto rej = engine.respondToJobOffer(pop1.entityId, "tech-201", false, "Busy on another call", 310);
    std::cout << "[Auto Reassignment] " << rej.message << "\n";

    auto acc = engine.respondToJobOffer(rej.entityId, "tech-203", true, "", 320);
    std::cout << "[Offer Accepted] " << acc.message << "\n";
    engine.updateJobProgress("REQ-5002", "tech-203", RequestStatus::Travelling, 330);
    engine.updateJobProgress("REQ-5002", "tech-203", RequestStatus::Arrived, 340);
    engine.submitEstimate("REQ-5002", "tech-203", 1200, 950, 0, "Replaced PPR elbow joint", 350);
    engine.respondToEstimate("REQ-5002", "cust-102", true, "", 360);
    engine.updateJobProgress("REQ-5002", "tech-203", RequestStatus::InProgress, 370);
    auto done = engine.updateJobProgress("REQ-5002", "tech-203", RequestStatus::Completed, 380);
    std::cout << "[Job Lifecycle] " << done.message << "\n\n";

    auto admVerify = engine.performAdminAction(
        "admin-301",
        "tech-204",
        AdminActionType::VerifyTechnician,
        "Verified CNIC & electrical trade license",
        400
    );
    std::cout << "[Admin Stack Push] " << admVerify.message
              << " | Usman status: " << toString(engine.findTechnician("tech-204")->verificationStatus) << "\n";

    auto admUndo = engine.undoLastAdminAction("admin-301");
    std::cout << "[Admin Stack Pop / Undo] " << admUndo.message
              << " | Usman status: " << toString(engine.findTechnician("tech-204")->verificationStatus) << "\n";

    return 0;
}
