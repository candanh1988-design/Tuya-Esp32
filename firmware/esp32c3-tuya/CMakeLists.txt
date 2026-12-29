##
# Cấu hình CMake mẫu cho ứng dụng TuyaOpen ESP32-C3
##
cmake_minimum_required(VERSION 3.16)

set(APP_PATH ${CMAKE_CURRENT_LIST_DIR})
get_filename_component(APP_NAME ${APP_PATH} NAME)

aux_source_directory(${APP_PATH}/src APP_SRCS)
set(APP_INC ${APP_PATH}/include)

target_sources(${EXAMPLE_LIB} PRIVATE ${APP_SRCS})
target_include_directories(${EXAMPLE_LIB} PRIVATE ${APP_INC})
