// The kernels only warn. Dropping the printf machinery makes OpenJPH's module as small as it can be.
#include "ojph_message.h"
namespace ojph {
void message_info::operator()(int, const char*, int, const char*, ...) {}
void message_warning::operator()(int, const char*, int, const char*, ...) {}
void message_error::operator()(int, const char*, int, const char*, ...) {}
static message_info i; static message_warning w; static message_error e;
message_info* get_info() { return &i; }
message_warning* get_warning() { return &w; }
message_error* get_error() { return &e; }
}
