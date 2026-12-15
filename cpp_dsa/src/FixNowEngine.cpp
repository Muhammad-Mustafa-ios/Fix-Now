#include "FixNowEngine.hpp"

#include <algorithm>
#include <cmath>

namespace fixnow {

std::string FixNowEngine::nextId(const std::string& prefix) {
    ++idCounter_;
    return prefix + "-" + std::to_string(idCounter_);
}

bool FixNowEngine::hasCategory(const Technician& tech, ServiceCategory cat) const {
    for (ServiceCategory c : tech.categories) {
        if (c == cat) return true;
    }
    return false;
}

bool FixNowEngine::hasSkill(const Technician& tech, const std::string& skillName) const {
    for (const std::string& s : tech.skills) {
        if (s == skillName) return true;
    }
    return false;
}

OperationResult FixNowEngine::registerTechnician(const Technician& tech) {
    if (tech.id.empty() || tech.fullName.empty()) {
        return {false, "Technician ID and full name are required.", ""};
    }
    if (technicians_.contains(tech.id)) {
        return {false, "Duplicate technician ID.", tech.id};
    }
    technicians_.put(tech.id, tech);

    for (ServiceCategory cat : tech.categories) {
        std::string key = toString(cat);
        LinkedList<std::string>* list = categoryTechIndex_.get(key);
        if (!list) {
            LinkedList<std::string> created;
            created.append(tech.id);
            categoryTechIndex_.put(key, created);
        } else {
            list->append(tech.id);
        }
    }
    return {true, "Technician registered in HashMap & category index.", tech.id};
}

const Technician* FixNowEngine::findTechnician(const std::string& techId) const {
    return technicians_.get(techId);
}

const ServiceRequest* FixNowEngine::findRequest(const std::string& requestId) const {
    return requests_.get(requestId);
}

const JobAssignment* FixNowEngine::findAssignment(const std::string& assignmentId) const {
    return assignments_.get(assignmentId);
}

OperationResult FixNowEngine::setTechnicianAvailability(
    const std::string& techId,
    AvailabilityStatus status
) {
    Technician* tech = technicians_.get(techId);
    if (!tech) return {false, "Technician not found.", techId};
    if (tech->verificationStatus != VerificationStatus::Verified && status == AvailabilityStatus::Online) {
        return {false, "Unverified or suspended technicians cannot go Online.", techId};
    }
    tech->availability = status;
    return {true, "Availability updated to " + toString(status), techId};
}

std::vector<MatchingCandidate> FixNowEngine::rankEligibleTechnicians(
    ServiceCategory category,
    const std::string& problemName,
    const std::string& requestArea,
    int baseVisitFeePKR,
    const std::vector<std::string>& excludedTechIds
) const {
    BinaryHeap<MatchingCandidate, CandidateScoreComparator> rankingHeap;
    const std::string catKey = toString(category);
    const LinkedList<std::string>* indexedIds = categoryTechIndex_.get(catKey);

    std::vector<std::string> candidateIds;
    if (indexedIds) {
        candidateIds = indexedIds->toVector();
    } else {
        for (const Technician& t : technicians_.values()) {
            candidateIds.push_back(t.id);
        }
    }

    for (const std::string& techId : candidateIds) {
        if (std::find(excludedTechIds.begin(), excludedTechIds.end(), techId) != excludedTechIds.end()) {
            continue;
        }
        const Technician* tech = technicians_.get(techId);
        if (!tech) continue;
        if (tech->verificationStatus != VerificationStatus::Verified) continue;
        if (tech->availability != AvailabilityStatus::Online) continue;

        bool exactSkill = hasSkill(*tech, problemName);
        if (!exactSkill && !hasCategory(*tech, category)) continue;

        int skillScore = exactSkill ? 100 : 72;
        double distKm = 0.0;
        int areaScore = areaGraph_.computeAreaScore(tech->area, requestArea, distKm);
        int reliabilityScore = std::clamp(tech->reliabilityScore, 0, 100);

        double ratio = static_cast<double>(tech->hourlyRatePKR) / std::max(500, baseVisitFeePKR);
        int priceScore = 96;
        if (ratio > 1.15 && ratio <= 1.45) {
            priceScore = 84;
        } else if (ratio > 1.45) {
            priceScore = std::max(55, static_cast<int>(std::round(100.0 - (ratio - 1.0) * 30.0)));
        }

        int totalScore = static_cast<int>(std::round(
            0.40 * skillScore +
            0.30 * areaScore +
            0.20 * reliabilityScore +
            0.10 * priceScore
        ));

        MatchingCandidate mc;
        mc.technicianId = tech->id;
        mc.technicianName = tech->fullName;
        mc.area = tech->area;
        mc.hourlyRatePKR = tech->hourlyRatePKR;
        mc.rating = tech->rating;
        mc.skillScore = skillScore;
        mc.areaScore = areaScore;
        mc.reliabilityScore = reliabilityScore;
        mc.priceScore = priceScore;
        mc.totalScore = totalScore;
        mc.distanceKm = distKm;

        rankingHeap.push(mc);
    }

    return rankingHeap.extractSortedCopy();
}

OperationResult FixNowEngine::submitServiceRequest(ServiceRequest req) {
    if (req.customerId.empty() || req.problemId.empty() || req.area.empty()) {
        return {false, "Customer ID, problem ID, and area are required.", ""};
    }

    // Duplicate open request protection
    for (const ServiceRequest& existing : requests_.values()) {
        if (existing.customerId == req.customerId &&
            existing.problemId == req.problemId &&
            existing.status != RequestStatus::Completed &&
            existing.status != RequestStatus::Cancelled) {
            return {false, "Duplicate active request exists for this problem: " + existing.id, existing.id};
        }
    }

    if (req.id.empty()) {
        req.id = nextId("REQ");
    }
    req.status = RequestStatus::Submitted;
    req.updatedAtEpoch = req.createdAtEpoch;
    req.statusHistory.push_back({RequestStatus::Submitted, req.createdAtEpoch, "Submitted to FixNow Engine"});

    requests_.put(req.id, req);
    urgentDispatchQueue_.push(DispatchQueueEntry{req.urgency, req.createdAtEpoch, req.id});

    return {true, "Request queued in Priority Queue.", req.id};
}

std::vector<DispatchQueueEntry> FixNowEngine::peekDispatchOrder() const {
    return urgentDispatchQueue_.extractSortedCopy();
}

OperationResult FixNowEngine::popNextRequestAndDispatch(std::int64_t nowEpoch) {
    if (urgentDispatchQueue_.empty()) {
        return {false, "Dispatch priority queue is empty.", ""};
    }

    DispatchQueueEntry entry = urgentDispatchQueue_.pop();
    ServiceRequest* req = requests_.get(entry.requestId);
    if (!req) {
        return {false, "Queued request record not found.", entry.requestId};
    }
    if (req->status == RequestStatus::Cancelled || req->status == RequestStatus::Completed) {
        return {false, "Skipped closed request.", req->id};
    }

    req->status = RequestStatus::Searching;
    req->updatedAtEpoch = nowEpoch;
    req->statusHistory.push_back({RequestStatus::Searching, nowEpoch, "Dequeued by urgency priority"});

    std::vector<MatchingCandidate> ranked = rankEligibleTechnicians(
        req->category,
        req->problemName,
        req->area,
        req->baseVisitFeePKR,
        req->rejectedTechnicianIds
    );
    req->matchingCandidates = ranked;

    if (ranked.empty()) {
        return {true, "No online verified technician currently available; remains in Searching.", req->id};
    }

    const MatchingCandidate& top = ranked.front();
    JobAssignment asn;
    asn.id = nextId("ASN");
    asn.requestId = req->id;
    asn.technicianId = top.technicianId;
    asn.technicianName = top.technicianName;
    asn.matchingScore = top.totalScore;
    asn.status = AssignmentStatus::Offered;
    asn.assignedAtEpoch = nowEpoch;

    assignments_.put(asn.id, asn);
    req->statusHistory.push_back({
        RequestStatus::Searching,
        nowEpoch,
        "Dispatched offer " + asn.id + " to " + top.technicianName + " (" + std::to_string(top.totalScore) + "%)"
    });

    return {true, "Offer " + asn.id + " dispatched to " + top.technicianName, asn.id};
}

OperationResult FixNowEngine::respondToJobOffer(
    const std::string& assignmentId,
    const std::string& technicianId,
    bool accepted,
    const std::string& rejectionReason,
    std::int64_t nowEpoch
) {
    Technician* tech = technicians_.get(technicianId);
    if (!tech) return {false, "Technician not found.", assignmentId};
    if (tech->verificationStatus != VerificationStatus::Verified) {
        return {false, "Only verified technicians may respond to job offers.", assignmentId};
    }

    JobAssignment* asn = assignments_.get(assignmentId);
    if (!asn || asn->technicianId != technicianId) {
        return {false, "Job assignment not found for technician.", assignmentId};
    }
    if (asn->status != AssignmentStatus::Offered) {
        return {false, "Offer already processed.", assignmentId};
    }

    ServiceRequest* req = requests_.get(asn->requestId);
    if (!req) return {false, "Service request not found.", asn->requestId};

    if (accepted) {
        // Duplicate-assignment protection
        if (!req->assignedTechnicianId.empty()) {
            return {false, "Request already assigned to another technician.", req->id};
        }
        for (const JobAssignment& other : assignments_.values()) {
            if (other.requestId == req->id &&
                other.id != asn->id &&
                (other.status == AssignmentStatus::Accepted || other.status == AssignmentStatus::Completed)) {
                return {false, "Duplicate assignment prevented.", req->id};
            }
        }

        asn->status = AssignmentStatus::Accepted;
        asn->respondedAtEpoch = nowEpoch;
        req->status = RequestStatus::Assigned;
        req->assignedTechnicianId = tech->id;
        req->assignedTechnicianName = tech->fullName;
        req->updatedAtEpoch = nowEpoch;
        req->statusHistory.push_back({
            RequestStatus::Assigned,
            nowEpoch,
            "Offer accepted by " + tech->fullName
        });
        return {true, "Job accepted.", req->id};
    }

    // Reject & automatic reassignment to next eligible technician
    asn->status = AssignmentStatus::Rejected;
    asn->respondedAtEpoch = nowEpoch;
    asn->rejectionReason = rejectionReason.empty() ? "Unavailable" : rejectionReason;

    if (std::find(req->rejectedTechnicianIds.begin(), req->rejectedTechnicianIds.end(), technicianId) ==
        req->rejectedTechnicianIds.end()) {
        req->rejectedTechnicianIds.push_back(technicianId);
    }

    std::vector<MatchingCandidate> nextRanked = rankEligibleTechnicians(
        req->category,
        req->problemName,
        req->area,
        req->baseVisitFeePKR,
        req->rejectedTechnicianIds
    );
    req->matchingCandidates = nextRanked;
    req->status = RequestStatus::Searching;
    req->assignedTechnicianId.clear();
    req->assignedTechnicianName.clear();
    req->updatedAtEpoch = nowEpoch;

    if (!nextRanked.empty()) {
        const MatchingCandidate& nextBest = nextRanked.front();
        JobAssignment newAsn;
        newAsn.id = nextId("ASN");
        newAsn.requestId = req->id;
        newAsn.technicianId = nextBest.technicianId;
        newAsn.technicianName = nextBest.technicianName;
        newAsn.matchingScore = nextBest.totalScore;
        newAsn.status = AssignmentStatus::Offered;
        newAsn.assignedAtEpoch = nowEpoch;
        assignments_.put(newAsn.id, newAsn);

        req->statusHistory.push_back({
            RequestStatus::Searching,
            nowEpoch,
            "Declined by " + tech->fullName + "; reassigned " + newAsn.id + " to " + nextBest.technicianName
        });
        return {true, "Reassigned to " + nextBest.technicianName, newAsn.id};
    }

    req->statusHistory.push_back({
        RequestStatus::Searching,
        nowEpoch,
        "Declined by " + tech->fullName + "; awaiting next eligible technician"
    });
    return {true, "Offer rejected; no fallback technician currently online.", req->id};
}

OperationResult FixNowEngine::updateJobProgress(
    const std::string& requestId,
    const std::string& technicianId,
    RequestStatus nextStatus,
    std::int64_t nowEpoch
) {
    ServiceRequest* req = requests_.get(requestId);
    if (!req || req->assignedTechnicianId != technicianId) {
        return {false, "Assigned request not found for technician.", requestId};
    }

    bool valid = false;
    if (nextStatus == RequestStatus::Travelling && req->status == RequestStatus::Assigned) valid = true;
    if (nextStatus == RequestStatus::Arrived && req->status == RequestStatus::Travelling) valid = true;
    if (nextStatus == RequestStatus::InProgress && req->status == RequestStatus::EstimateApproved) valid = true;
    if (nextStatus == RequestStatus::Completed && req->status == RequestStatus::InProgress) valid = true;

    if (!valid) {
        return {false, "Invalid progress state transition.", requestId};
    }

    req->status = nextStatus;
    req->updatedAtEpoch = nowEpoch;
    req->statusHistory.push_back({nextStatus, nowEpoch, "Transitioned to " + toString(nextStatus)});

    if (nextStatus == RequestStatus::Completed) {
        if (Technician* tech = technicians_.get(technicianId)) {
            tech->completedJobsCount += 1;
        }
        for (const std::string& key : assignments_.keys()) {
            if (JobAssignment* asn = assignments_.get(key)) {
                if (asn->requestId == req->id && asn->technicianId == technicianId &&
                    asn->status == AssignmentStatus::Accepted) {
                    asn->status = AssignmentStatus::Completed;
                    asn->respondedAtEpoch = nowEpoch;
                }
            }
        }
    }

    return {true, "Progress updated to " + toString(nextStatus), req->id};
}

OperationResult FixNowEngine::submitEstimate(
    const std::string& requestId,
    const std::string& technicianId,
    int labourCostPKR,
    int partsCostPKR,
    int additionalChargesPKR,
    const std::string& notes,
    std::int64_t nowEpoch
) {
    if (labourCostPKR < 0 || partsCostPKR < 0 || additionalChargesPKR < 0) {
        return {false, "Cost fields cannot be negative.", requestId};
    }
    int total = labourCostPKR + partsCostPKR + additionalChargesPKR;
    if (total <= 0) {
        return {false, "Total estimate must exceed Rs. 0.", requestId};
    }
    ServiceRequest* req = requests_.get(requestId);
    if (!req || req->assignedTechnicianId != technicianId) {
        return {false, "Assigned request not found.", requestId};
    }
    if (req->status != RequestStatus::Arrived) {
        return {false, "Technician must arrive before submitting an estimate.", requestId};
    }

    ServiceEstimate est;
    est.id = nextId("EST");
    est.requestId = req->id;
    est.technicianId = technicianId;
    est.labourCostPKR = labourCostPKR;
    est.partsCostPKR = partsCostPKR;
    est.additionalChargesPKR = additionalChargesPKR;
    est.totalCostPKR = total;
    est.notes = notes;
    est.status = "pending";
    est.submittedAtEpoch = nowEpoch;

    req->hasEstimate = true;
    req->estimate = est;
    req->status = RequestStatus::EstimateSubmitted;
    req->updatedAtEpoch = nowEpoch;
    req->statusHistory.push_back({RequestStatus::EstimateSubmitted, nowEpoch, "Submitted " + est.id});

    return {true, "Estimate submitted.", est.id};
}

OperationResult FixNowEngine::respondToEstimate(
    const std::string& requestId,
    const std::string& customerId,
    bool approved,
    const std::string& note,
    std::int64_t nowEpoch
) {
    ServiceRequest* req = requests_.get(requestId);
    if (!req || req->customerId != customerId) {
        return {false, "Customer request not found.", requestId};
    }
    if (req->status != RequestStatus::EstimateSubmitted || !req->hasEstimate) {
        return {false, "No pending estimate awaiting customer decision.", requestId};
    }

    if (approved) {
        req->estimate.status = "approved";
        req->status = RequestStatus::EstimateApproved;
        req->statusHistory.push_back({RequestStatus::EstimateApproved, nowEpoch, "Estimate approved by customer"});
    } else {
        req->estimate.status = "rejected";
        req->status = RequestStatus::Arrived;
        req->statusHistory.push_back({RequestStatus::Arrived, nowEpoch, note.empty() ? "Estimate rejected" : note});
    }
    req->updatedAtEpoch = nowEpoch;
    return {true, approved ? "Estimate approved." : "Estimate rejected.", req->id};
}

OperationResult FixNowEngine::performAdminAction(
    const std::string& adminId,
    const std::string& technicianId,
    AdminActionType actionType,
    const std::string& summary,
    std::int64_t nowEpoch
) {
    Technician* tech = technicians_.get(technicianId);
    if (!tech) return {false, "Technician not found.", technicianId};

    VerificationStatus prevVer = tech->verificationStatus;
    AvailabilityStatus prevAvail = tech->availability;

    switch (actionType) {
        case AdminActionType::VerifyTechnician:
        case AdminActionType::ReactivateTechnician:
            if (tech->verificationStatus == VerificationStatus::Verified) {
                return {false, "Technician already verified.", technicianId};
            }
            tech->verificationStatus = VerificationStatus::Verified;
            break;
        case AdminActionType::RejectTechnician:
            if (tech->verificationStatus == VerificationStatus::Rejected) {
                return {false, "Technician already rejected.", technicianId};
            }
            tech->verificationStatus = VerificationStatus::Rejected;
            tech->availability = AvailabilityStatus::Offline;
            break;
        case AdminActionType::SuspendTechnician:
            if (tech->verificationStatus == VerificationStatus::Suspended) {
                return {false, "Technician already suspended.", technicianId};
            }
            tech->verificationStatus = VerificationStatus::Suspended;
            tech->availability = AvailabilityStatus::Offline;
            break;
    }

    AdminActionRecord rec;
    rec.id = nextId("ACT");
    rec.adminId = adminId;
    rec.actionType = actionType;
    rec.targetTechnicianId = tech->id;
    rec.targetTechnicianName = tech->fullName;
    rec.summary = summary;
    rec.reversible = true;
    rec.previousVerificationStatus = prevVer;
    rec.previousAvailability = prevAvail;
    rec.undone = false;
    rec.createdAtEpoch = nowEpoch;

    adminUndoStack_.push(rec);
    adminAuditLog_.prepend(rec);

    return {true, "Administrative action applied and pushed to LIFO Stack.", rec.id};
}

OperationResult FixNowEngine::undoLastAdminAction(const std::string& adminId) {
    if (adminId.empty()) return {false, "Admin ID required.", ""};
    if (adminUndoStack_.empty()) {
        return {false, "Undo stack is empty.", ""};
    }

    AdminActionRecord top = adminUndoStack_.pop();
    Technician* tech = technicians_.get(top.targetTechnicianId);
    if (!tech) {
        return {false, "Target technician not found for undo.", top.id};
    }

    tech->verificationStatus = top.previousVerificationStatus;
    tech->availability = (top.previousVerificationStatus == VerificationStatus::Verified)
        ? top.previousAvailability
        : AvailabilityStatus::Offline;

    if (AdminActionRecord* logged = adminAuditLog_.findFirst([&](const AdminActionRecord& item) {
        return item.id == top.id;
    })) {
        logged->undone = true;
    }

    return {true, "Reverted " + top.targetTechnicianName + " to " + toString(tech->verificationStatus), top.id};
}

std::vector<AdminActionRecord> FixNowEngine::getAdminAuditLog() const {
    return adminAuditLog_.toVector();
}

} // namespace fixnow
