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
    @Volatile private var ttsReady = false
    @Volatile private var ttsFalhou = false
    @Volatile private var ttsSemPortugues = false
    private val falasPendentes = java.util.concurrent.ConcurrentLinkedQueue<String>()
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

    private val htmlPickerLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            if (uri != null) {
                try { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: SecurityException) {}
                ioExecutor.execute {
                    val html = contentResolver.openInputStream(uri)?.bufferedReader()?.readText() ?: ""
                    File(pastaDados(), "vistoria.html").writeText(html)
                    runOnUiThread { carregarHtmlExterno(html) }
                }
            }
        }

    private val excelPickerLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            if (uri != null) processExcelUri(uri)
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
            // Sem o pacote pt-BR, fala com a voz padrão do aparelho em vez de ficar mudo.
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                ttsSemPortugues = true
                tts?.setLanguage(Locale.getDefault())
            }
            // Trata os avisos como navegação: saem no volume de mídia.
            tts?.setAudioAttributes(
                android.media.AudioAttributes.Builder()
                    .setUsage(android.media.AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            ttsReady = true
            while (true) dizer(falasPendentes.poll() ?: break, TextToSpeech.QUEUE_ADD)
        } else {
            ttsFalhou = true
        }
    }

    private fun dizer(texto: String, modo: Int) {
        if (texto.isBlank() || ttsFalhou) return
        if (ttsReady) tts?.speak(texto, modo, null, "vistoria_tts") else falasPendentes.add(texto)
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

    /** Copia a planilha escolhida; quem lê (xls, xlsx, csv...) é o trecheiro.js. */
    private fun processExcelUri(uri: Uri) {
        ioExecutor.execute {
            try {
                contentResolver.openInputStream(uri)?.use { input ->
                    arquivoPlanilha().outputStream().use { input.copyTo(it) }
                } ?: throw IllegalStateException("não foi possível abrir o arquivo")
                runOnUiThread { webView.evaluateJavascript("Trecheiro.importar()", null) }
            } catch (e: Exception) {
                val msg = JSONObject.quote("Erro ao abrir a planilha: " + (e.message ?: ""))
                runOnUiThread { webView.evaluateJavascript("alert($msg)", null) }
            }
        }
    }

    private fun arquivoPlanilha() = File(cacheDir, "planilha_ncs")

    // Fora de pastaDados(), que é esvaziada ao importar um PDF.
    private fun arquivoAbertas() = File(filesDir, "ncs_abertas.json")

    private fun carregarHtmlExterno(html: String) {
        // Inserção literal: Regex.replace() apagaria as barras invertidas do que for inserido.
        val script = "<script src=\"file:///android_asset/trecheiro.js\"></script>"
        val fimBody = html.lastIndexOf("</body>", ignoreCase = true)
        val finalHtml = if (fimBody >= 0) html.substring(0, fimBody) + script + html.substring(fimBody) else html + script
        webView.loadDataWithBaseURL("file:///android_asset/", finalHtml, "text/html", "UTF-8", null)
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun openHtmlPicker() {
            runOnUiThread { htmlPickerLauncher.launch(arrayOf("text/html", "*/*")) }
        }

        @JavascriptInterface
        fun openExcelPicker() {
            runOnUiThread { excelPickerLauncher.launch(arrayOf("*/*")) }
        }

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
        fun exportKmz(fileName: String, kml: String) {
            runOnUiThread {
                try {
                    val dir = File(cacheDir, "export").apply { mkdirs() }
                    val out = File(dir, fileName)
                    java.util.zip.ZipOutputStream(out.outputStream()).use { zip ->
                        zip.putNextEntry(java.util.zip.ZipEntry("doc.kml"))
                        zip.write(kml.toByteArray(Charsets.UTF_8))
                        zip.closeEntry()
                    }
                    val uri = androidx.core.content.FileProvider.getUriForFile(
                        this@MainActivity, packageName + ".fileprovider", out)
                    val i = Intent(Intent.ACTION_SEND).apply {
                        type = "application/vnd.google-earth.kmz"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(i, "Salvar / compartilhar KMZ"))
                } catch (e: Exception) {
                    webView.evaluateJavascript("alert('Erro ao gerar KMZ: " + e.message + "')", null)
                }
            }
        }

        /** Fala na hora, cortando o que estiver sendo dito. */
        @JavascriptInterface
        fun speak(text: String) = dizer(text, TextToSpeech.QUEUE_FLUSH)

        /** Entra na fila, sem cortar o aviso anterior. */
        @JavascriptInterface
        fun falar(text: String) = dizer(text, TextToSpeech.QUEUE_ADD)

        @JavascriptInterface
        fun calar() {
            falasPendentes.clear()
            tts?.stop()
        }

        /** Motivo provável de a voz não sair, ou vazio se está tudo certo. */
        @JavascriptInterface
        fun problemaVoz(): String {
            val audio = getSystemService(AUDIO_SERVICE) as android.media.AudioManager
            return when {
                ttsFalhou -> "O celular está sem motor de voz. Instale ou ative os Serviços de Fala do Google."
                audio.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) == 0 -> "O volume de mídia está no zero."
                ttsSemPortugues -> "A voz em português não está instalada. Baixe em Configurações > Conversão de texto em voz."
                else -> ""
            }
        }

        @JavascriptInterface
        fun lerPlanilha(): String = Base64.encodeToString(arquivoPlanilha().readBytes(), Base64.NO_WRAP)

        @JavascriptInterface
        fun lerAbertas(): String = if (arquivoAbertas().exists()) arquivoAbertas().readText() else "[]"

        @JavascriptInterface
        fun salvarAbertas(json: String): Boolean = try {
            arquivoAbertas().writeText(json)
            true
        } catch (_: Exception) {
            false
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
