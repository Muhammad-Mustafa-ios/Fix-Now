#pragma once

#include "AreaGraph.hpp"
#include "HashMap.hpp"
#include "LinkedList.hpp"
#include "Models.hpp"
#include "PriorityQueue.hpp"
#include "Stack.hpp"

#include <cstdint>
#include <string>
#include <vector>

namespace fixnow {

struct OperationResult {
    bool ok = false;
    std::string message;
    std::string entityId;
};

struct DispatchQueueEntry {
    UrgencyLevel urgency;
    std::int64_t createdAtEpoch;
    std::string requestId;
};

struct DispatchQueueComparator {
    bool operator()(const DispatchQueueEntry& a, const DispatchQueueEntry& b) const {
        int urgA = static_cast<int>(a.urgency);
        int urgB = static_cast<int>(b.urgency);
        if (urgA != urgB) return urgA > urgB;
        if (a.createdAtEpoch != b.createdAtEpoch) return a.createdAtEpoch < b.createdAtEpoch;
        return a.requestId < b.requestId;
    }
};

struct CandidateScoreComparator {
    bool operator()(const MatchingCandidate& a, const MatchingCandidate& b) const {
        if (a.totalScore != b.totalScore) return a.totalScore > b.totalScore;
        if (a.areaScore != b.areaScore) return a.areaScore > b.areaScore;
        return a.hourlyRatePKR < b.hourlyRatePKR;
    }
};

/**
 * Core OOP + DSA Engine for FixNow.
 * Coordinates HashMap storage, AreaGraph shortest-path distances,
 * BinaryHeap priority queues, LinkedList indices, and LIFO Stack Undo.
 */
class FixNowEngine {
private:
    HashMap<std::string, Technician> technicians_;
    HashMap<std::string, ServiceRequest> requests_;
    HashMap<std::string, JobAssignment> assignments_;
    HashMap<std::string, LinkedList<std::string>> categoryTechIndex_;

    BinaryHeap<DispatchQueueEntry, DispatchQueueComparator> urgentDispatchQueue_;
    Stack<AdminActionRecord> adminUndoStack_;
    LinkedList<AdminActionRecord> adminAuditLog_;
    AreaGraph areaGraph_;

    std::int64_t idCounter_ = 1000;

    std::string nextId(const std::string& prefix);
    bool hasCategory(const Technician& tech, ServiceCategory cat) const;
    bool hasSkill(const Technician& tech, const std::string& skillName) const;

public:
    FixNowEngine() = default;

    // Registration & lookup
    OperationResult registerTechnician(const Technician& tech);
    const Technician* findTechnician(const std::string& techId) const;
    const ServiceRequest* findRequest(const std::string& requestId) const;
    const JobAssignment* findAssignment(const std::string& assignmentId) const;
    OperationResult setTechnicianAvailability(const std::string& techId, AvailabilityStatus status);

    // Matching & Priority Queue Dispatch
    std::vector<MatchingCandidate> rankEligibleTechnicians(
        ServiceCategory category,
        const std::string& problemName,
        const std::string& requestArea,
        int baseVisitFeePKR,
        const std::vector<std::string>& excludedTechIds = {}
    ) const;

    OperationResult submitServiceRequest(ServiceRequest req);
    std::vector<DispatchQueueEntry> peekDispatchOrder() const;
    OperationResult popNextRequestAndDispatch(std::int64_t nowEpoch);

    // Offer acceptance / rejection + duplicate-assignment protection
    OperationResult respondToJobOffer(
        const std::string& assignmentId,
        const std::string& technicianId,
        bool accepted,
        const std::string& rejectionReason,
        std::int64_t nowEpoch
    );

    // Strict progress transitions & PKR estimate workflow
    OperationResult updateJobProgress(
        const std::string& requestId,
        const std::string& technicianId,
        RequestStatus nextStatus,
        std::int64_t nowEpoch
    );

    OperationResult submitEstimate(
        const std::string& requestId,
        const std::string& technicianId,
        int labourCostPKR,
        int partsCostPKR,
        int additionalChargesPKR,
        const std::string& notes,
        std::int64_t nowEpoch
    );

    OperationResult respondToEstimate(
        const std::string& requestId,
        const std::string& customerId,
        bool approved,
        const std::string& note,
        std::int64_t nowEpoch
    );

    // Administrator Verification & LIFO Stack Undo
    OperationResult performAdminAction(
        const std::string& adminId,
        const std::string& technicianId,
        AdminActionType actionType,
        const std::string& summary,
        std::int64_t nowEpoch
    );

    OperationResult undoLastAdminAction(const std::string& adminId);

    std::vector<AdminActionRecord> getAdminAuditLog() const;
    std::size_t undoStackSize() const { return adminUndoStack_.size(); }
    const AreaGraph& areaGraph() const { return areaGraph_; }
};

} // namespace fixnow
