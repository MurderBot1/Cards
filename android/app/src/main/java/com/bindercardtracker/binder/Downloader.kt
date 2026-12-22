package com.bindercardtracker.binder

import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * HTTP downloads for the C++ backend (native/binder_android/src/jni_bridge.cpp), which has no libcurl on Android:
 * it calls [download] from its background thread to fetch the card catalog on first launch.
 */
object Downloader {
    private const val BUFFER_BYTES = 256 * 1024
    private const val MAX_FILE_BYTES = 4L shl 30 // as cardfetch::kMaxFileBytes: nothing real is near it

    /**
     * GETs [url] (following redirects; GitHub release assets redirect to a CDN) into [dest], which is created or
     * truncated. Returns the HTTP status; on a non-2xx status nothing is left at [dest]. [timeoutSeconds] bounds
     * connecting and a stalled read, not the whole transfer. Throws on a connection failure (the C++ side turns
     * that into its own error).
     */
    /** Tells the C++ side how big the body is (Content-Length), once known, so the setup screen can show "x of y". */
    @JvmStatic
    external fun reportSize(bytes: Long)

    @JvmStatic
    fun download(url: String, dest: String, timeoutSeconds: Int): Int {
        // https only (HttpURLConnection doesn't follow a redirect that leaves https)
        require(url.startsWith("https://")) { "refusing to download over an unencrypted connection" }
        val file = File(dest)
        file.parentFile?.mkdirs()
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = timeoutSeconds * 1000
            conn.readTimeout = timeoutSeconds * 1000
            conn.instanceFollowRedirects = true
            conn.setRequestProperty("User-Agent", "BinderCardTracker/1.0 (personal card-collection app)")
            val status = conn.responseCode
            if (status !in 200..299) {
                file.delete()
                return status
            }
            val length = conn.contentLengthLong
            if (length > 0) reportSize(length)
            conn.inputStream.use { input ->
                file.outputStream().use { output ->
                    val buffer = ByteArray(BUFFER_BYTES)
                    var received = 0L
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        received += n
                        if (received > MAX_FILE_BYTES) throw java.io.IOException("the download is too large")
                        output.write(buffer, 0, n)
                    }
                }
            }
            return status
        } catch (e: Exception) {
            file.delete()
            throw e
        } finally {
            conn.disconnect()
        }
    }
}
