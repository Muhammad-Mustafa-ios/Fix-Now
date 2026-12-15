cmake_minimum_required(VERSION 3.18.1)
project(fixnow_native LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Compile the shared FixNow C++17 DSA Engine and JNI bridge into libfixnow_jni.so
add_library(fixnow_jni SHARED
    FixNowJniBridge.cpp
    ../../cpp_dsa/src/FixNowEngine.cpp
)

target_include_directories(fixnow_jni PRIVATE
    ../../cpp_dsa/include
)

find_library(log-lib log)
target_link_libraries(fixnow_jni ${log-lib})
