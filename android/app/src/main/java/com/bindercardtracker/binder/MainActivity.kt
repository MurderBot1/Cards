package com.bindercardtracker.binder

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.ValueCallback
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ProgressBar
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import java.io.File

/**
 * The Android counterpart of the desktop window: a native WebView pointed at the same C++ backend the desktop
 * app runs (see [NativeBackend]), serving the same frontend over localhost.
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val MAX_LOAD_RETRIES = 40 // ~10s at 250ms apart
        private const val RETRY_DELAY_MS = 250L
        private const val RELEASES_PREFIX = "https://github.com/MurderBot1/Cards/releases/"
        // the shop's pages that may be opened in the browser: Stripe's seller sign-up and payment pages, PayPal's payment page,
        // Shippo's shipping labels, and the big carriers' tracking pages
        private val SHOP_PREFIXES = listOf(
            "https://connect.stripe.com/", "https://checkout.stripe.com/", "https://www.paypal.com/", "https://www.sandbox.paypal.com/",
            "https://shippo-delivery-east.s3.amazonaws.com/", "https://shippo-delivery-west.s3.amazonaws.com/",
            "https://tools.usps.com/", "https://www.ups.com/", "https://www.fedex.com/", "https://www.dhl.com/"
        )
        private val DATA_FILES = listOf("cards.sqlite3", "card-vectors.cvi", "dinov2_vits14.onnx", "ocr_det.onnx", "ocr_rec.onnx", "ocr_dict.txt") // carddownload::Options::files
    }

    private var serverUrl = ""
    private var unmeteredCallback: ConnectivityManager.NetworkCallback? = null

    private lateinit var webView: WebView
    private lateinit var loadingOverlay: View
    private val mainHandler = Handler(Looper.getMainLooper())
    private var loadAttempts = 0

    // <input type="file"> in the page (importing a collection): the system's file picker, answered back to the WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val pickFile =
        registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
            filePathCallback?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
            filePathCallback = null
        }

    private val requestCameraPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* handled lazily by onPermissionRequest below */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        loadingOverlay = findViewById(R.id.loadingOverlay)

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED
        ) {
            requestCameraPermission.launch(Manifest.permission.CAMERA)
        }

        val frontendDir = extractFrontendAssets()
        val needsDownload = DATA_FILES.any { !File(filesDir, "data/$it").exists() }
        val metered = isOnMeteredNetwork()
        val askFirst = needsDownload && metered
        // With the catalog already here, the backend also checks for a newer one on launch (about 1.2 GB when there is
        // one), which is left for an unmetered connection.
        val port = NativeBackend.start(filesDir.absolutePath, frontendDir.absolutePath, 0, !askFirst && (needsDownload || !metered))
        if (port <= 0) {
            // Nothing to load; the reason is in logcat (tag "Binder").
            loadingOverlay.visibility = View.GONE
            return
        }
        serverUrl = NativeBackend.url()
        configureWebView()
        webView.addJavascriptInterface(UpdateBridge(), "BinderAndroid")
        loadWhenReady()
        if (askFirst) askAboutMeteredDownload()
    }

    /** True on mobile data or any connection the system flags as metered (or when there's no connection to judge). */
    private fun isOnMeteredNetwork(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        return cm.isActiveNetworkMetered
    }

    /** The catalog is large, so on a metered connection let the user choose between downloading now and waiting
     * for an unmetered one (Wi-Fi). Waiting registers a callback that starts the download once one is available. */
    private fun askAboutMeteredDownload() {
        AlertDialog.Builder(this)
            .setTitle(R.string.download_title)
            .setMessage(R.string.download_message)
            .setCancelable(false)
            .setPositiveButton(R.string.download_now) { _, _ -> NativeBackend.startDownload() }
            .setNegativeButton(R.string.download_wait_wifi) { _, _ -> startDownloadOnUnmeteredNetwork() }
            .show()
    }

    private fun startDownloadOnUnmeteredNetwork() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
            .build()
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                cm.unregisterNetworkCallback(this)
                unmeteredCallback = null
                NativeBackend.startDownload()
            }
        }
        unmeteredCallback = callback
        cm.registerNetworkCallback(request, callback)
    }

    override fun onDestroy() {
        unmeteredCallback?.let {
            (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(it)
            unmeteredCallback = null
        }
        super.onDestroy()
    }

    /** Copies assets/frontend/ (bundled by app/build.gradle.kts's
     * copyFrontendAssets task) to a real filesystem path under this app's
     * private storage — Android assets aren't plain files the native
     * code can open, only reachable through AssetManager, so this makes
     * them a normal directory the C++ server can serve. Cheap enough (a
     * few small text files) to redo on every launch rather than caching. */
    private fun extractFrontendAssets(): File {
        val dest = File(filesDir, "frontend")
        copyAssetDir("frontend", dest)
        return dest
    }

    private fun copyAssetDir(assetPath: String, destDir: File) {
        destDir.mkdirs()
        val entries = assets.list(assetPath) ?: return
        if (entries.isEmpty()) {
            // A file, not a directory — list() returns empty for files too.
            return
        }
        for (entry in entries) {
            val childAssetPath = "$assetPath/$entry"
            val childEntries = assets.list(childAssetPath)
            if (childEntries != null && childEntries.isNotEmpty()) {
                copyAssetDir(childAssetPath, File(destDir, entry))
            } else {
                assets.open(childAssetPath).use { input ->
                    File(destDir, entry).outputStream().use { output -> input.copyTo(output) }
                }
            }
        }
    }

    private fun configureWebView() {
        CookieManager.getInstance().setAcceptCookie(true)  // the backend signs the page in with a cookie (the default, made explicit)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            // The scan flow calls getUserMedia() as soon as its modal
            // opens (see js/app.js) — same UX as the desktop build, which
            // doesn't wait for an extra tap either.
            mediaPlaybackRequiresUserGesture = false
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams,
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                return try {
                    pickFile.launch("*/*")
                    true
                } catch (e: Exception) {
                    filePathCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val hasCamera = ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) ==
                        PackageManager.PERMISSION_GRANTED
                    val videoResources = request.resources.filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE }
                    if (hasCamera && videoResources.isNotEmpty() && isAppOrigin(request.origin)) {
                        request.grant(videoResources.toTypedArray())
                    } else {
                        request.deny()
                    }
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            // Only the app's own pages load here: any other page would get the BinderAndroid bridge. Outside pages open
            // through openExternal (the system browser).
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                !isAppOrigin(request.url)

            override fun onPageFinished(view: WebView, url: String) {
                loadingOverlay.visibility = View.GONE
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                // The server thread may not be accepting yet — retry instead
                // of showing a dead page. See loadWhenReady().
                if (request.isForMainFrame) {
                    scheduleRetry()
                }
            }
        }
    }

    /** Whether an address is served by this app's own loopback server. */
    private fun isAppOrigin(uri: Uri): Boolean {
        val app = Uri.parse(serverUrl)
        return uri.scheme == app.scheme && uri.host == app.host && uri.port == app.port
    }

    /** "." and ".." segments (also as %2e) are resolved by the browser, which would escape the release pages. */
    private fun hasDotSegments(url: String): Boolean {
        val path = url.substringBefore('?').substringBefore('#').lowercase()
        if ("%2f" in path || "%5c" in path) return true
        return path.replace("%2e", ".").split('/').any { it == "." || it == ".." }
    }

    private fun loadWhenReady() {
        loadAttempts = 0
        webView.loadUrl(serverUrl)
    }

    private fun scheduleRetry() {
        loadAttempts++
        if (loadAttempts >= MAX_LOAD_RETRIES) {
            return // give up silently rather than loop forever; onReceivedError already logged it
        }
        mainHandler.postDelayed({ webView.loadUrl(serverUrl) }, RETRY_DELAY_MS)
    }

    /** What the page's "update available" banner calls (js/updates.js): the in-app update (below), or, as a fallback,
     * opening this project's GitHub release pages and files in the browser. */
    private inner class UpdateBridge {
        private val updater = ApkUpdater(this@MainActivity)

        /** In-app update: download this release's APK (checked against its SHA-256), then open the installer. Each
         * returns JSON like the desktop backend's update routes (see ApkUpdater and js/updates.js). */
        @JavascriptInterface
        fun updateStart(url: String, sha256: String): String = updater.start(url, sha256)

        /** Saves an exported CSV to the Downloads folder; returns JSON { ok, where? | error? } (see js/fileSave.js). */
        @JavascriptInterface
        fun saveFile(name: String, text: String): String {
            if (!Regex("^[^/\\\\:*?\"<>|\\u0000-\\u001f.][^/\\\\:*?\"<>|\\u0000-\\u001f]{0,115}\\.csv$", RegexOption.IGNORE_CASE).matches(name)) {
                return """{"ok":false,"error":"that isn't a name this can save"}"""
            }
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, name)
                        put(MediaStore.Downloads.MIME_TYPE, "text/csv")
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: return """{"ok":false,"error":"couldn't create the file"}"""
                    contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray(Charsets.UTF_8)) }
                    """{"ok":true,"where":"your Downloads folder"}"""
                } else {
                    // before Android 10 there is no permission-free way into Downloads: use the app's own folder
                    val dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir
                    dir.mkdirs()
                    File(dir, name).writeText(text, Charsets.UTF_8)
                    """{"ok":true,"where":"${dir.absolutePath.replace("\\", "/")}"}"""
                }
            } catch (e: Exception) {
                """{"ok":false,"error":"couldn't save the file"}"""
            }
        }

        @JavascriptInterface
        fun updateStatus(): String = updater.status()

        @JavascriptInterface
        fun updateInstall(): String = updater.install()

        @JavascriptInterface
        fun openExternal(url: String): Boolean {
            // this project's releases (the update banner) and the shop's pages (see SHOP_PREFIXES)
            val release = url.startsWith(RELEASES_PREFIX) && !hasDotSegments(url)
            if (!(release || SHOP_PREFIXES.any { url.startsWith(it) }) || url.length > 400) return false
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            } catch (e: Exception) {
                false
            }
        }
    }

    /** Back closes what is open in the page, or leaves the open list or settings page (window.binderBack, js/back.js);
     * with nothing left to leave (or no page loaded) it does the system's usual thing. */
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        webView.evaluateJavascript("!!(window.binderBack && window.binderBack())") { handled ->
            if (handled != "true") super@MainActivity.onBackPressed()
        }
    }
}
