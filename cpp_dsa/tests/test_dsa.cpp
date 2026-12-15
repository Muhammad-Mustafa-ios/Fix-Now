#include "AreaGraph.hpp"
#include "FixNowEngine.hpp"
#include "HashMap.hpp"
#include "LinkedList.hpp"
#include "PriorityQueue.hpp"
#include "Stack.hpp"

#include <cassert>
#include <cmath>
#include <iostream>
#include <string>

using namespace fixnow;

static void testHashMap() {
    HashMap<std::string, int> map(4);
    for (int i = 0; i < 60; ++i) {
        map.put("key-" + std::to_string(i), i * 10);
    }
    assert(map.size() == 60);
    assert(map.bucketCount() >= 64); // Verified dynamic rehashing
    assert(*map.get("key-42") == 420);
    map.put("key-42", 999);
    assert(*map.get("key-42") == 999);
    assert(map.remove("key-10"));
    assert(!map.contains("key-10"));
    assert(map.size() == 59);
}

static void testLinkedList() {
    LinkedList<std::string> list;
    list.append("A");
    list.append("B");
    list.prepend("START");
    assert(list.size() == 3);
    assert(list.popFront() == "START");
    assert(list.removeFirst([](const std::string& v) { return v == "B"; }));
    assert(list.size() == 1);
    assert(list.toVector()[0] == "A");
}

static void testStackUndo() {
    Stack<std::string> st;
    st.push("ACT-1");
    st.push("ACT-2");
    st.push("ACT-3");
    assert(st.size() == 3);
    assert(st.peek() == "ACT-3");
    assert(st.pop() == "ACT-3");
    assert(st.pop() == "ACT-2");
    assert(st.pop() == "ACT-1");
    assert(st.empty());
}

static void testAreaGraphDijkstra() {
    AreaGraph graph;
    assert(std::abs(graph.shortestDistanceKm("DHA Phase 5, Lahore", "DHA Phase 5, Lahore") - 0.0) < 0.001);
    double d1 = graph.shortestDistanceKm("DHA Phase 5, Lahore", "Model Town, Lahore");
    assert(std::abs(d1 - 11.8) < 0.01); // Direct 11.8 vs via Gulberg 9.5 + 6.2 = 15.7
    double d2 = graph.shortestDistanceKm("F-10 Markaz, Islamabad", "Bahria Town, Islamabad");
    assert(std::abs(d2 - 26.5) < 0.01);
}

static void testPriorityQueueAndEngine() {
    FixNowEngine engine;

    Technician t1;
    t1.id = "tech-1";
    t1.fullName = "Tariq Mehmood";
    t1.area = "DHA Phase 5, Lahore";
    t1.categories = {ServiceCategory::Plumbing};
    t1.skills = {"Pipe Replacement"};
    t1.hourlyRatePKR = 1500;
    t1.availability = AvailabilityStatus::Online;
    t1.verificationStatus = VerificationStatus::Verified;
    t1.reliabilityScore = 98;
    engine.registerTechnician(t1);

    Technician t2;
    t2.id = "tech-2";
    t2.fullName = "Bilal Ahmed";
    t2.area = "Gulberg III, Lahore";
    t2.categories = {ServiceCategory::Plumbing};
    t2.skills = {"Pipe Replacement"};
    t2.hourlyRatePKR = 1300;
    t2.availability = AvailabilityStatus::Online;
    t2.verificationStatus = VerificationStatus::Verified;
    t2.reliabilityScore = 90;
    engine.registerTechnician(t2);

    Technician pendingTech;
    pendingTech.id = "tech-pending";
    pendingTech.fullName = "Usman Farooq";
    pendingTech.area = "DHA Phase 5, Lahore";
    pendingTech.categories = {ServiceCategory::Plumbing};
    pendingTech.skills = {"Pipe Replacement"};
    pendingTech.availability = AvailabilityStatus::Offline;
    pendingTech.verificationStatus = VerificationStatus::Pending;
    engine.registerTechnician(pendingTech);

    // Unverified technician cannot go online
    assert(!engine.setTechnicianAvailability("tech-pending", AvailabilityStatus::Online).ok);

    // Normal request queued before Urgent request -> Urgent must dequeue first
    ServiceRequest rNormal;
    rNormal.id = "REQ-N";
    rNormal.customerId = "c1";
    rNormal.customerName = "Ali";
    rNormal.category = ServiceCategory::Plumbing;
    rNormal.problemId = "p-leak";
    rNormal.problemName = "Water Leakage";
    rNormal.area = "DHA Phase 5, Lahore";
    rNormal.urgency = UrgencyLevel::Normal;
    rNormal.createdAtEpoch = 100;
    assert(engine.submitServiceRequest(rNormal).ok);

    // Duplicate open request protection
    assert(!engine.submitServiceRequest(rNormal).ok);

    ServiceRequest rUrgent;
    rUrgent.id = "REQ-U";
    rUrgent.customerId = "c2";
    rUrgent.customerName = "Ayesha";
    rUrgent.category = ServiceCategory::Plumbing;
    rUrgent.problemId = "p-pipe";
    rUrgent.problemName = "Pipe Replacement";
    rUrgent.area = "DHA Phase 5, Lahore";
    rUrgent.urgency = UrgencyLevel::Urgent;
    rUrgent.createdAtEpoch = 200;
    assert(engine.submitServiceRequest(rUrgent).ok);

    auto firstPop = engine.popNextRequestAndDispatch(300);
    assert(firstPop.ok);
    const JobAssignment* offered1 = engine.findAssignment(firstPop.entityId);
    assert(offered1 != nullptr);
    assert(offered1->requestId == "REQ-U"); // Urgent preempted Normal
    assert(offered1->technicianId == "tech-1"); // Closer + higher reliability

    // Reject by tech-1 triggers automatic reassignment to tech-2
    auto rej = engine.respondToJobOffer(offered1->id, "tech-1", false, "Busy", 310);
    assert(rej.ok);
    const JobAssignment* offered2 = engine.findAssignment(rej.entityId);
    assert(offered2 != nullptr);
    assert(offered2->technicianId == "tech-2");

    // Accept and invalid transition check
    assert(engine.respondToJobOffer(offered2->id, "tech-2", true, "", 320).ok);
    assert(!engine.updateJobProgress("REQ-U", "tech-2", RequestStatus::Completed, 325).ok);
    assert(engine.updateJobProgress("REQ-U", "tech-2", RequestStatus::Travelling, 330).ok);
    assert(engine.updateJobProgress("REQ-U", "tech-2", RequestStatus::Arrived, 340).ok);
    assert(engine.submitEstimate("REQ-U", "tech-2", 1300, 700, 0, "PPR valve", 350).ok);
    assert(engine.respondToEstimate("REQ-U", "c2", true, "", 360).ok);
    assert(engine.updateJobProgress("REQ-U", "tech-2", RequestStatus::InProgress, 370).ok);
    assert(engine.updateJobProgress("REQ-U", "tech-2", RequestStatus::Completed, 380).ok);
    assert(engine.findTechnician("tech-2")->completedJobsCount == 1);

    // Admin Verify + LIFO Stack Undo
    assert(engine.performAdminAction("adm", "tech-pending", AdminActionType::VerifyTechnician, "CNIC ok", 400).ok);
    assert(engine.findTechnician("tech-pending")->verificationStatus == VerificationStatus::Verified);
    assert(engine.undoLastAdminAction("adm").ok);
    assert(engine.findTechnician("tech-pending")->verificationStatus == VerificationStatus::Pending);
}

int main() {
    testHashMap();
    testLinkedList();
    testStackUndo();
    testAreaGraphDijkstra();
    testPriorityQueueAndEngine();
    std::cout << "All FixNow C++ DSA unit tests passed.\n";
    return 0;
}
