#pragma once

#include "HashMap.hpp"
#include "PriorityQueue.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <string>
#include <vector>

namespace fixnow {

/**
 * Weighted Undirected Locality Graph for Pakistani Service Areas.
 * Computes shortest travel distance via Dijkstra's Algorithm using custom HashMap & BinaryHeap.
 */
class AreaGraph {
public:
    struct Edge {
        std::string neighbor;
        double distanceKm;
    };

private:
    HashMap<std::string, std::vector<Edge>> adj_;

    struct DijkstraNode {
        double dist;
        std::string area;
    };

    struct MinDistComparator {
        bool operator()(const DijkstraNode& a, const DijkstraNode& b) const {
            return a.dist < b.dist;
        }
    };

    static std::string extractCity(const std::string& area) {
        auto pos = area.rfind(',');
        if (pos == std::string::npos) return area;
        std::string city = area.substr(pos + 1);
        std::size_t start = city.find_first_not_of(" \t");
        if (start == std::string::npos) return "";
        return city.substr(start);
    }

public:
    AreaGraph() { seedDefaultPakistaniLocalities(); }

    void addLocality(const std::string& area) {
        if (!adj_.contains(area)) {
            adj_.put(area, {});
        }
    }

    void addRoad(const std::string& from, const std::string& to, double distanceKm) {
        addLocality(from);
        addLocality(to);
        if (auto* listA = adj_.get(from)) {
            listA->push_back(Edge{to, distanceKm});
        }
        if (auto* listB = adj_.get(to)) {
            listB->push_back(Edge{from, distanceKm});
        }
    }

    void seedDefaultPakistaniLocalities() {
        adj_.clear();

        // Lahore metro network
        addRoad("DHA Phase 5, Lahore", "Gulberg III, Lahore", 9.5);
        addRoad("Gulberg III, Lahore", "Model Town, Lahore", 6.2);
        addRoad("DHA Phase 5, Lahore", "Model Town, Lahore", 11.8);

        // Islamabad / Rawalpindi twin-city network
        addRoad("F-10 Markaz, Islamabad", "Satellite Town, Rawalpindi", 12.4);
        addRoad("Satellite Town, Rawalpindi", "Bahria Town, Islamabad", 18.0);
        addRoad("F-10 Markaz, Islamabad", "Bahria Town, Islamabad", 26.5);

        // Karachi metro network
        addRoad("Clifton Block 5, Karachi", "Gulshan-e-Iqbal, Karachi", 17.5);

        // Inter-city motorway links (used only as fallback when intra-city supply is unavailable)
        addRoad("Gulberg III, Lahore", "Bahria Town, Islamabad", 365.0);
        addRoad("Model Town, Lahore", "Gulshan-e-Iqbal, Karachi", 1210.0);
    }

    /**
     * Computes shortest road distance (km) between two localities using Dijkstra's algorithm.
     */
    double shortestDistanceKm(const std::string& source, const std::string& target) const {
        if (source == target) return 0.0;
        if (!adj_.contains(source) || !adj_.contains(target)) {
            return extractCity(source) == extractCity(target) ? 14.0 : 400.0;
        }

        HashMap<std::string, double> dist;
        for (const std::string& node : adj_.keys()) {
            dist.put(node, std::numeric_limits<double>::infinity());
        }
        dist.put(source, 0.0);

        BinaryHeap<DijkstraNode, MinDistComparator> pq;
        pq.push(DijkstraNode{0.0, source});

        while (!pq.empty()) {
            DijkstraNode curr = pq.pop();
            const double* recorded = dist.get(curr.area);
            if (recorded && curr.dist > *recorded) continue;
            if (curr.area == target) return curr.dist;

            const auto* edges = adj_.get(curr.area);
            if (!edges) continue;
            for (const Edge& edge : *edges) {
                double candidateDist = curr.dist + edge.distanceKm;
                double* neighborDist = dist.get(edge.neighbor);
                if (neighborDist && candidateDist < *neighborDist) {
                    *neighborDist = candidateDist;
                    pq.push(DijkstraNode{candidateDist, edge.neighbor});
                }
            }
        }

        return extractCity(source) == extractCity(target) ? 14.0 : 400.0;
    }

    /**
     * Converts shortest-path travel distance into a normalized 0-100 area proximity score.
     */
    int computeAreaScore(const std::string& technicianArea, const std::string& requestArea, double& outKm) const {
        outKm = shortestDistanceKm(technicianArea, requestArea);
        if (outKm <= 0.1) return 100;
        if (outKm <= 30.0) {
            // Smooth linear decay within same metro region: 100 -> 68
            return std::max(68, static_cast<int>(std::round(100.0 - outKm * 1.1)));
        }
        return 35; // Different city / long-distance penalty
    }
};

} // namespace fixnow
