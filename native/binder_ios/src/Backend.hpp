// The C++ backend (store, recognition, HTTP server) inside the iOS app — the counterpart of binder_android's JNI bridge.
#pragma once

#include <string>

namespace binder_ios {

// Starts the backend once and returns the port it serves on (127.0.0.1), or -1 (the reason is in the log).
// `download_now` false holds the first-launch catalog download back until start_download().
int start_backend(bool download_now);

// The address to load once start_backend has returned a port. It carries this launch's token, which the server answers
// with a cookie; without it every API call is refused. Don't log it.
std::string backend_url();

// Starts the catalog download that start_backend(false) held back.
void start_download();

// Whether the catalog files are still missing from the app's data directory (so a download is coming).
bool catalog_missing();

}  // namespace binder_ios
