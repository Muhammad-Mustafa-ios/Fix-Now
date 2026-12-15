cmake_minimum_required(VERSION 3.16)
project(fixnow_dsa LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(fixnow_dsa STATIC
    src/FixNowEngine.cpp
)

target_include_directories(fixnow_dsa PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}/include
)

add_executable(fixnow_cli
    src/main.cpp
)
target_link_libraries(fixnow_cli PRIVATE fixnow_dsa)

enable_testing()
add_executable(test_dsa
    tests/test_dsa.cpp
)
target_link_libraries(test_dsa PRIVATE fixnow_dsa)
add_test(NAME FixNowDSATests COMMAND test_dsa)
