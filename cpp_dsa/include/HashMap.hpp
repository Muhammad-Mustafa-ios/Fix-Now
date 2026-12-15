#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <utility>
#include <vector>

namespace fixnow {

template <typename K>
struct CustomHasher;

template <>
struct CustomHasher<std::string> {
    std::size_t operator()(const std::string& key) const {
        // FNV-1a 64-bit hash for strong string key distribution
        std::uint64_t hash = 14695981039346656037ULL;
        for (unsigned char c : key) {
            hash ^= c;
            hash *= 1099511628211ULL;
        }
        return static_cast<std::size_t>(hash);
    }
};

template <>
struct CustomHasher<int> {
    std::size_t operator()(int key) const {
        return static_cast<std::size_t>(key * 2654435761U);
    }
};

/**
 * Custom Hash Table using Separate Chaining and dynamic load-factor rehashing.
 * Provides O(1) average-case lookup, insertion, and deletion without std::unordered_map.
 */
template <typename K, typename V, typename Hasher = CustomHasher<K>>
class HashMap {
private:
    struct BucketNode {
        K key;
        V value;
        BucketNode* next;
        BucketNode(const K& k, const V& v, BucketNode* n)
            : key(k), value(v), next(n) {}
    };

    std::vector<BucketNode*> buckets_;
    std::size_t count_ = 0;
    Hasher hasher_;
    static constexpr double MAX_LOAD_FACTOR = 0.75;

    std::size_t bucketIndex(const K& key, std::size_t capacity) const {
        return hasher_(key) % capacity;
    }

    void rehash(std::size_t newCapacity) {
        std::vector<BucketNode*> newBuckets(newCapacity, nullptr);
        for (BucketNode* head : buckets_) {
            BucketNode* curr = head;
            while (curr != nullptr) {
                BucketNode* nxt = curr->next;
                std::size_t idx = bucketIndex(curr->key, newCapacity);
                curr->next = newBuckets[idx];
                newBuckets[idx] = curr;
                curr = nxt;
            }
        }
        buckets_.swap(newBuckets);
    }

public:
    explicit HashMap(std::size_t initialCapacity = 32)
        : buckets_(initialCapacity < 8 ? 8 : initialCapacity, nullptr) {}

    ~HashMap() { clear(); }

    HashMap(const HashMap& other) : buckets_(other.buckets_.size(), nullptr) {
        for (BucketNode* head : other.buckets_) {
            for (BucketNode* curr = head; curr != nullptr; curr = curr->next) {
                put(curr->key, curr->value);
            }
        }
    }

    HashMap& operator=(const HashMap& other) {
        if (this == &other) return *this;
        clear();
        buckets_.assign(other.buckets_.size(), nullptr);
        for (BucketNode* head : other.buckets_) {
            for (BucketNode* curr = head; curr != nullptr; curr = curr->next) {
                put(curr->key, curr->value);
            }
        }
        return *this;
    }

    void put(const K& key, const V& value) {
        if (static_cast<double>(count_ + 1) / static_cast<double>(buckets_.size()) > MAX_LOAD_FACTOR) {
            rehash(buckets_.size() * 2);
        }
        std::size_t idx = bucketIndex(key, buckets_.size());
        for (BucketNode* curr = buckets_[idx]; curr != nullptr; curr = curr->next) {
            if (curr->key == key) {
                curr->value = value;
                return;
            }
        }
        buckets_[idx] = new BucketNode(key, value, buckets_[idx]);
        ++count_;
    }

    V* get(const K& key) {
        std::size_t idx = bucketIndex(key, buckets_.size());
        for (BucketNode* curr = buckets_[idx]; curr != nullptr; curr = curr->next) {
            if (curr->key == key) {
                return &(curr->value);
            }
        }
        return nullptr;
    }

    const V* get(const K& key) const {
        std::size_t idx = bucketIndex(key, buckets_.size());
        for (BucketNode* curr = buckets_[idx]; curr != nullptr; curr = curr->next) {
            if (curr->key == key) {
                return &(curr->value);
            }
        }
        return nullptr;
    }

    bool contains(const K& key) const {
        return get(key) != nullptr;
    }

    bool remove(const K& key) {
        std::size_t idx = bucketIndex(key, buckets_.size());
        BucketNode* prev = nullptr;
        BucketNode* curr = buckets_[idx];
        while (curr != nullptr) {
            if (curr->key == key) {
                if (prev) {
                    prev->next = curr->next;
                } else {
                    buckets_[idx] = curr->next;
                }
                delete curr;
                --count_;
                return true;
            }
            prev = curr;
            curr = curr->next;
        }
        return false;
    }

    std::vector<V> values() const {
        std::vector<V> out;
        out.reserve(count_);
        for (BucketNode* head : buckets_) {
            for (BucketNode* curr = head; curr != nullptr; curr = curr->next) {
                out.push_back(curr->value);
            }
        }
        return out;
    }

    std::vector<K> keys() const {
        std::vector<K> out;
        out.reserve(count_);
        for (BucketNode* head : buckets_) {
            for (BucketNode* curr = head; curr != nullptr; curr = curr->next) {
                out.push_back(curr->key);
            }
        }
        return out;
    }

    void clear() {
        for (BucketNode*& head : buckets_) {
            BucketNode* curr = head;
            while (curr != nullptr) {
                BucketNode* nxt = curr->next;
                delete curr;
                curr = nxt;
            }
            head = nullptr;
        }
        count_ = 0;
    }

    std::size_t size() const { return count_; }
    bool empty() const { return count_ == 0; }
    std::size_t bucketCount() const { return buckets_.size(); }
};

} // namespace fixnow
