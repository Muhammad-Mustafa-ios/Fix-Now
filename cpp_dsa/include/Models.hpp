#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace fixnow {

// Strictly residential home repair categories (vehicle services excluded)
enum class ServiceCategory {
    Electrical,
    Plumbing,
    Appliance,
    Carpentry
};

enum class UrgencyLevel {
    Normal = 0,
    Urgent = 1
};

enum class AvailabilityStatus {
    Online,
    Busy,
    Offline
};

enum class VerificationStatus {
    Pending,
    Verified,
    Rejected,
    Suspended
};

enum class RequestStatus {
    Submitted,
    Searching,
    Assigned,
    Travelling,
    Arrived,
    EstimateSubmitted,
    EstimateApproved,
    InProgress,
    Completed,
    Cancelled
};

enum class AssignmentStatus {
    Offered,
    Accepted,
    Rejected,
    Completed
};

enum class AdminActionType {
    VerifyTechnician,
    RejectTechnician,
    SuspendTechnician,
    ReactivateTechnician
};

struct StatusTimestamp {
    RequestStatus status;
    std::int64_t timestampEpoch;
    std::string note;
};

struct ServiceEstimate {
    std::string id;
    std::string requestId;
    std::string technicianId;
    int labourCostPKR = 0;
    int partsCostPKR = 0;
    int additionalChargesPKR = 0;
    int totalCostPKR = 0;
    std::string notes;
    std::string status = "pending"; // pending | approved | rejected
    std::int64_t submittedAtEpoch = 0;
};

struct MatchingCandidate {
    std::string technicianId;
    std::string technicianName;
    std::string area;
    int hourlyRatePKR = 0;
    double rating = 0.0;
    int skillScore = 0;
    int areaScore = 0;
    int reliabilityScore = 0;
    int priceScore = 0;
    int totalScore = 0;
    double distanceKm = 0.0;
};

struct Technician {
    std::string id;
    std::string fullName;
    std::string area;
    std::vector<ServiceCategory> categories;
    std::vector<std::string> skills;
    int experienceYears = 0;
    int hourlyRatePKR = 1200;
    AvailabilityStatus availability = AvailabilityStatus::Offline;
    VerificationStatus verificationStatus = VerificationStatus::Pending;
    int reliabilityScore = 85; // 0..100
    int completedJobsCount = 0;
    double rating = 0.0;
};

struct ServiceRequest {
    std::string id;
    std::string customerId;
    std::string customerName;
    ServiceCategory category = ServiceCategory::Electrical;
    std::string problemId;
    std::string problemName;
    std::string description;
    std::string area;
    int baseVisitFeePKR = 1200;
    UrgencyLevel urgency = UrgencyLevel::Normal;
    RequestStatus status = RequestStatus::Submitted;
    std::string assignedTechnicianId;
    std::string assignedTechnicianName;
    std::vector<std::string> rejectedTechnicianIds;
    std::vector<MatchingCandidate> matchingCandidates;
    bool hasEstimate = false;
    ServiceEstimate estimate;
    std::vector<StatusTimestamp> statusHistory;
    std::int64_t createdAtEpoch = 0;
    std::int64_t updatedAtEpoch = 0;
};

struct JobAssignment {
    std::string id;
    std::string requestId;
    std::string technicianId;
    std::string technicianName;
    int matchingScore = 0;
    AssignmentStatus status = AssignmentStatus::Offered;
    std::int64_t assignedAtEpoch = 0;
    std::int64_t respondedAtEpoch = 0;
    std::string rejectionReason;
};

struct AdminActionRecord {
    std::string id;
    std::string adminId;
    AdminActionType actionType = AdminActionType::VerifyTechnician;
    std::string targetTechnicianId;
    std::string targetTechnicianName;
    std::string summary;
    bool reversible = true;
    VerificationStatus previousVerificationStatus = VerificationStatus::Pending;
    AvailabilityStatus previousAvailability = AvailabilityStatus::Offline;
    bool undone = false;
    std::int64_t createdAtEpoch = 0;
};

inline std::string toString(ServiceCategory cat) {
    switch (cat) {
        case ServiceCategory::Electrical: return "electrical";
        case ServiceCategory::Plumbing: return "plumbing";
        case ServiceCategory::Appliance: return "appliance";
        case ServiceCategory::Carpentry: return "carpentry";
    }
    return "electrical";
}

inline std::string toString(RequestStatus st) {
    switch (st) {
        case RequestStatus::Submitted: return "submitted";
        case RequestStatus::Searching: return "searching";
        case RequestStatus::Assigned: return "assigned";
        case RequestStatus::Travelling: return "travelling";
        case RequestStatus::Arrived: return "arrived";
        case RequestStatus::EstimateSubmitted: return "estimate_submitted";
        case RequestStatus::EstimateApproved: return "estimate_approved";
        case RequestStatus::InProgress: return "in_progress";
        case RequestStatus::Completed: return "completed";
        case RequestStatus::Cancelled: return "cancelled";
    }
    return "submitted";
}

inline std::string toString(VerificationStatus vs) {
    switch (vs) {
        case VerificationStatus::Pending: return "pending";
        case VerificationStatus::Verified: return "verified";
        case VerificationStatus::Rejected: return "rejected";
        case VerificationStatus::Suspended: return "suspended";
    }
    return "pending";
}

inline std::string toString(AvailabilityStatus av) {
    switch (av) {
        case AvailabilityStatus::Online: return "online";
        case AvailabilityStatus::Busy: return "busy";
        case AvailabilityStatus::Offline: return "offline";
    }
    return "offline";
}

} // namespace fixnow
