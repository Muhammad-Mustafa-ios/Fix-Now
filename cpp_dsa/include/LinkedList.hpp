#pragma once

#include <cstddef>
#include <stdexcept>
#include <utility>
#include <vector>

namespace fixnow {

/**
 * Custom Singly-Linked List template (no std::list dependency).
 * Used for ordered status audit histories, assignment chains, and FIFO queues.
 */
template <typename T>
class LinkedList {
private:
    struct Node {
        T data;
        Node* next;
        explicit Node(const T& value) : data(value), next(nullptr) {}
        explicit Node(T&& value) : data(std::move(value)), next(nullptr) {}
    };

    Node* head_ = nullptr;
    Node* tail_ = nullptr;
    std::size_t size_ = 0;

public:
    LinkedList() = default;

    ~LinkedList() { clear(); }

    LinkedList(const LinkedList& other) {
        for (Node* curr = other.head_; curr != nullptr; curr = curr->next) {
            append(curr->data);
        }
    }

    LinkedList& operator=(const LinkedList& other) {
        if (this == &other) return *this;
        clear();
        for (Node* curr = other.head_; curr != nullptr; curr = curr->next) {
            append(curr->data);
        }
        return *this;
    }

    LinkedList(LinkedList&& other) noexcept
        : head_(other.head_), tail_(other.tail_), size_(other.size_) {
        other.head_ = nullptr;
        other.tail_ = nullptr;
        other.size_ = 0;
    }

    LinkedList& operator=(LinkedList&& other) noexcept {
        if (this == &other) return *this;
        clear();
        head_ = other.head_;
        tail_ = other.tail_;
        size_ = other.size_;
        other.head_ = nullptr;
        other.tail_ = nullptr;
        other.size_ = 0;
        return *this;
    }

    void append(const T& value) {
        Node* node = new Node(value);
        if (!tail_) {
            head_ = tail_ = node;
        } else {
            tail_->next = node;
            tail_ = node;
        }
        ++size_;
    }

    void prepend(const T& value) {
        Node* node = new Node(value);
        node->next = head_;
        head_ = node;
        if (!tail_) {
            tail_ = node;
        }
        ++size_;
    }

    T popFront() {
        if (!head_) {
            throw std::out_of_range("LinkedList::popFront on empty list");
        }
        Node* oldHead = head_;
        T value = std::move(oldHead->data);
        head_ = head_->next;
        if (!head_) {
            tail_ = nullptr;
        }
        delete oldHead;
        --size_;
        return value;
    }

    template <typename Predicate>
    T* findFirst(Predicate pred) {
        for (Node* curr = head_; curr != nullptr; curr = curr->next) {
            if (pred(curr->data)) {
                return &(curr->data);
            }
        }
        return nullptr;
    }

    template <typename Predicate>
    bool removeFirst(Predicate pred) {
        Node* prev = nullptr;
        Node* curr = head_;
        while (curr != nullptr) {
            if (pred(curr->data)) {
                if (prev) {
                    prev->next = curr->next;
                } else {
                    head_ = curr->next;
                }
                if (curr == tail_) {
                    tail_ = prev;
                }
                delete curr;
                --size_;
                return true;
            }
            prev = curr;
            curr = curr->next;
        }
        return false;
    }

    void clear() {
        Node* curr = head_;
        while (curr != nullptr) {
            Node* nxt = curr->next;
            delete curr;
            curr = nxt;
        }
        head_ = nullptr;
        tail_ = nullptr;
        size_ = 0;
    }

    std::size_t size() const { return size_; }
    bool empty() const { return size_ == 0; }

    std::vector<T> toVector() const {
        std::vector<T> out;
        out.reserve(size_);
        for (Node* curr = head_; curr != nullptr; curr = curr->next) {
            out.push_back(curr->data);
        }
        return out;
    }
};

} // namespace fixnow
