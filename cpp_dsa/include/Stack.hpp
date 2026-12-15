#pragma once

#include <cstddef>
#include <stdexcept>
#include <utility>
#include <vector>

namespace fixnow {

/**
 * Custom LIFO Stack implemented with linked nodes.
 * Provides O(1) push, pop, and peek for Administrative Undo Operations.
 */
template <typename T>
class Stack {
private:
    struct Node {
        T data;
        Node* next;
        explicit Node(const T& v, Node* n) : data(v), next(n) {}
        explicit Node(T&& v, Node* n) : data(std::move(v)), next(n) {}
    };

    Node* top_ = nullptr;
    std::size_t size_ = 0;

public:
    Stack() = default;

    ~Stack() { clear(); }

    Stack(const Stack& other) {
        std::vector<T> items = other.toVector();
        for (auto it = items.rbegin(); it != items.rend(); ++it) {
            push(*it);
        }
    }

    Stack& operator=(const Stack& other) {
        if (this == &other) return *this;
        clear();
        std::vector<T> items = other.toVector();
        for (auto it = items.rbegin(); it != items.rend(); ++it) {
            push(*it);
        }
        return *this;
    }

    void push(const T& value) {
        top_ = new Node(value, top_);
        ++size_;
    }

    void push(T&& value) {
        top_ = new Node(std::move(value), top_);
        ++size_;
    }

    T pop() {
        if (!top_) {
            throw std::out_of_range("Stack::pop on empty stack");
        }
        Node* node = top_;
        T value = std::move(node->data);
        top_ = top_->next;
        delete node;
        --size_;
        return value;
    }

    const T& peek() const {
        if (!top_) {
            throw std::out_of_range("Stack::peek on empty stack");
        }
        return top_->data;
    }

    T& peekMutable() {
        if (!top_) {
            throw std::out_of_range("Stack::peekMutable on empty stack");
        }
        return top_->data;
    }

    void clear() {
        while (top_ != nullptr) {
            Node* nxt = top_->next;
            delete top_;
            top_ = nxt;
        }
        size_ = 0;
    }

    bool empty() const { return size_ == 0; }
    std::size_t size() const { return size_; }

    // Returns elements from top of stack to bottom
    std::vector<T> toVector() const {
        std::vector<T> result;
        result.reserve(size_);
        for (Node* curr = top_; curr != nullptr; curr = curr->next) {
            result.push_back(curr->data);
        }
        return result;
    }
};

} // namespace fixnow
