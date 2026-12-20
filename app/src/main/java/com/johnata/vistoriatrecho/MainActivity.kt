package com.johnata.vistoriatrecho

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.speech.tts.TextToSpeech
import android.util.Base64
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    private lateinit var webView: WebView
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private val ioExecutor = Executors.newSingleThreadExecutor()

    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null

    private val locationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { perms ->
            val granted = perms[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                perms[Manifest.permission.ACCESS_COARSE_LOCATION] == true
            pendingGeoCallback?.invoke(pendingGeoOrigin, granted, false)
            pendingGeoCallback = null
            pendingGeoOrigin = null
        }

    private val pdfPickerLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            if (uri != null) {
                try {
                    contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                } catch (_: SecurityException) {}
                processPdfUri(uri)
            }
        }

    private val kmzPickerLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            if (uri != null) {
                processKmzUri(uri)
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        tts = TextToSpeech(this, this)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.setGeolocationEnabled(true)
            settings.allowFileAccess = true
            settings.allowContentAccess = true
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            addJavascriptInterface(AndroidBridge(), "AndroidApp")

            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    handleIncomingIntent(intent)
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onGeolocationPermissionsShowPrompt(
                    origin: String,
                    callback: GeolocationPermissions.Callback
                ) {
                    val fine = ContextCompat.checkSelfPermission(
                        this@MainActivity, Manifest.permission.ACCESS_FINE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED
                    val coarse = ContextCompat.checkSelfPermission(
                        this@MainActivity, Manifest.permission.ACCESS_COARSE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED

                    if (fine || coarse) {
                        callback.invoke(origin, true, false)
                    } else {
                        pendingGeoOrigin = origin
                        pendingGeoCallback = callback
                        locationPermissionLauncher.launch(
                            arrayOf(
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                            )
                        )
                    }
                }
            }
        }

        setContentView(webView)
        webView.loadUrl("file:///android_asset/index.html")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent?.action == Intent.ACTION_VIEW && intent.data != null) {
            processPdfUri(intent.data!!)
            intent.action = null
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val res = tts?.setLanguage(Locale("pt", "BR"))
            ttsReady = res != TextToSpeech.LANG_MISSING_DATA &&
                res != TextToSpeech.LANG_NOT_SUPPORTED
        }
    }

    private fun pastaDados(): File {
        val dir = File(filesDir, "last_vistoria")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun getFileName(uri: Uri): String {
        var name = "Relatorio_NCs.pdf"
        contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0 && cursor.moveToFirst()) {
                name = cursor.getString(idx) ?: name
            }
        }
        return name
    }

    private fun processPdfUri(uri: Uri) {
        val docName = getFileName(uri)
        runOnUiThread {
            webView.evaluateJavascript("window.onPdfStart(${JSONObject.quote(docName)});", null)
        }

        ioExecutor.execute {
            try {
                val tempPdf = File(cacheDir, "input_ncs.pdf")
                contentResolver.openInputStream(uri)?.use { input ->
                    tempPdf.outputStream().use { out -> input.copyTo(out) }
                } ?: throw IllegalStateException("Não foi possível abrir o PDF.")

                val meta = NcPdfParser.parsePdf(
                    context = this,
                    pdfFile = tempPdf,
                    outDir = pastaDados(),
                    docTitle = docName,
                    onProgress = { done, total ->
                        runOnUiThread {
                            webView.evaluateJavascript("window.onPdfProgress($done, $total);", null)
                        }
                    }
                )

                runOnUiThread {
                    webView.evaluateJavascript("window.onPdfDone(${JSONObject.quote(meta.toString())});", null)
                }
            } catch (e: Exception) {
                val msg = JSONObject.quote(e.message ?: "Erro ao processar o PDF.")
                runOnUiThread {
                    webView.evaluateJavascript("window.onPdfError($msg);", null)
                }
            }
        }
    }

    private fun processKmzUri(uri: Uri) {
        val name = getFileName(uri)
        val isKmz = name.lowercase().endsWith(".kmz")
        ioExecutor.execute {
            try {
                val json = contentResolver.openInputStream(uri)?.use { input ->
                    KmzParser.parseToJson(input, isKmz)
                } ?: throw IllegalStateException("Não foi possível ler o arquivo KMZ/KML.")

                File(pastaDados(), "kmz.json").writeText(json.toString())
                runOnUiThread {
                    webView.evaluateJavascript("window.onKmzLoaded(${JSONObject.quote(json.toString())});", null)
                }
            } catch (e: Exception) {
                runOnUiThread {
                    webView.evaluateJavascript("window.onPdfError(${JSONObject.quote(e.message ?: "Erro ao ler KMZ.")});", null)
                }
            }
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun openPdfPicker() {
            runOnUiThread {
                pdfPickerLauncher.launch(arrayOf("application/pdf"))
            }
        }

        @JavascriptInterface
        fun openKmzPicker() {
            runOnUiThread {
                kmzPickerLauncher.launch(arrayOf("*/*"))
            }
        }

        @JavascriptInterface
        fun getSavedMeta(): String {
            val f = File(pastaDados(), "meta.json")
            return if (f.exists()) f.readText() else ""
        }

        @JavascriptInterface
        fun getSavedKmz(): String {
            val f = File(pastaDados(), "kmz.json")
            return if (f.exists()) f.readText() else ""
        }

        @JavascriptInterface
        fun getPhotoDataUrl(fileName: String): String {
            if (fileName.isBlank()) return ""
            val f = File(pastaDados(), fileName)
            if (!f.exists()) return ""
            val b64 = Base64.encodeToString(f.readBytes(), Base64.NO_WRAP)
            return "data:image/jpeg;base64,$b64"
        }

        @JavascriptInterface
        fun speak(text: String) {
            if (ttsReady && text.isNotBlank()) {
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "vistoria_tts")
            }
        }

        @JavascriptInterface
        fun shareText(title: String, body: String) {
            runOnUiThread {
                val i = Intent(Intent.ACTION_SEND).apply {
                    putExtra(Intent.EXTRA_SUBJECT, title)
                    putExtra(Intent.EXTRA_TEXT, body)
                    type = "text/plain"
                }
                startActivity(Intent.createChooser(i, "Compartilhar relatório"))
            }
        }
    }

    override fun onDestroy() {
        tts?.stop()
        tts?.shutdown()
        ioExecutor.shutdown()
        super.onDestroy()
    }
}
