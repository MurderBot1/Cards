package com.bindercardtracker.binder

/**
 * The C++ backend (native/binder_android) — card store, recognition and the HTTP server the WebView talks to.
 */
object NativeBackend {
    init {
        System.loadLibrary("onnxruntime") // packaged from the onnxruntime-android AAR; libbinder_native links against it
        System.loadLibrary("binder_native")
    }

    /**
     * Starts the backend (once; later calls return the port it's already serving on). [filesDir] holds db.json,
     * the logs and the card catalog (under data/); [frontendDir] is the extracted frontend assets. [port] <= 0
     * uses the app's usual port (so the page keeps its stored sign-in and settings), or a free one if that is taken. [downloadNow] false holds the first-launch catalog download back until [startDownload].
     * Returns the port, or -1 if it couldn't start (the reason is in logcat, tag "Binder").
     */
    @JvmStatic
    external fun start(filesDir: String, frontendDir: String, port: Int, downloadNow: Boolean): Int

    /**
     * The address to load once [start] has returned a port. It carries this launch's token, which the server answers
     * with a cookie; without it every API call is refused, so no other app on the device can use the backend.
     */
    @JvmStatic
    external fun url(): String

    /** Starts the catalog download that [start] held back (no-op if nothing is missing or it's already running). */
    @JvmStatic
    external fun startDownload()

    @JvmStatic
    external fun stop()
}
