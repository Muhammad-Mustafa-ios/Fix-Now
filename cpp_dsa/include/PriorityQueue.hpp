#pragma once

#include <cstddef>
#include <stdexcept>
#include <utility>
#include <vector>

namespace fixnow {

/**
 * Custom Binary Heap (Priority Queue) without std::priority_queue.
 * Comparator(a, b) returns true if `a` has strictly higher priority than `b`.
 * Time Complexity:
 *   push: O(log n)
 *   pop:  O(log n)
 *   peek: O(1)
 */
template <typename T, typename Comparator>
class BinaryHeap {
private:
    std::vector<T> heap_;
    Comparator comp_;

    void siftUp(std::size_t idx) {
        while (idx > 0) {
            std::size_t parent = (idx - 1) / 2;
            if (comp_(heap_[idx], heap_[parent])) {
                std::swap(heap_[idx], heap_[parent]);
                idx = parent;
            } else {
                break;
            }
        }
    }

    void siftDown(std::size_t idx) {
        const std::size_t n = heap_.size();
        while (true) {
            std::size_t best = idx;
            std::size_t left = 2 * idx + 1;
            std::size_t right = 2 * idx + 2;

            if (left < n && comp_(heap_[left], heap_[best])) {
                best = left;
            }
            if (right < n && comp_(heap_[right], heap_[best])) {
                best = right;
            }
            if (best == idx) break;
            std::swap(heap_[idx], heap_[best]);
            idx = best;
        }
    }

public:
    BinaryHeap() = default;
    explicit BinaryHeap(Comparator comp) : comp_(std::move(comp)) {}

    void push(const T& item) {
        heap_.push_back(item);
        siftUp(heap_.size() - 1);
    }

    void push(T&& item) {
        heap_.push_back(std::move(item));
        siftUp(heap_.size() - 1);
    }

    T pop() {
        if (heap_.empty()) {
            throw std::out_of_range("BinaryHeap::pop on empty heap");
        }
        T top = std::move(heap_[0]);
        if (heap_.size() > 1) {
            heap_[0] = std::move(heap_.back());
            heap_.pop_back();
            siftDown(0);
        } else {
            heap_.pop_back();
        }
        return top;
    }

    const T& peek() const {
        if (heap_.empty()) {
            throw std::out_of_range("BinaryHeap::peek on empty heap");
        }
        return heap_[0];
    }

    bool empty() const { return heap_.empty(); }
    std::size_t size() const { return heap_.size(); }
    void clear() { heap_.clear(); }

    // Extracts all elements in strict priority order into a vector (drains a copy)
    std::vector<T> extractSortedCopy() const {
        BinaryHeap<T, Comparator> copy(*this);
        std::vector<T> out;
        out.reserve(copy.size());
        while (!copy.empty()) {
            out.push_back(copy.pop());
        }
        return out;
    }
};

struct UrgentRequestComparator {
    bool operator()(const std::pair<int, std::pair<std::int64_t, std::string>>& a,
                    const std::pair<int, std::pair<std::int64_t, std::string>>& b) const {
        // Higher urgency first (1 > 0); tie-break by earlier timestamp (FIFO)
        if (a.first != b.first) return a.first > b.first;
        if (a.second.first != b.second.first) return a.second.first < b.second.first;
        return a.second.second < b.second.second;
    }
};

} // namespace fixnow
