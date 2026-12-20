package com.johnata.vistoriatrecho

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject
import com.tom_roush.pdfbox.text.PDFTextStripper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.regex.Pattern

data class ParsedNc(
    var index: Int,
    var pageIndex: Int,
    var codigo: String = "",
    var rodovia: String = "",
    var rodoviaNome: String = "",
    var km: String = "",
    var kmNum: Double = 0.0,
    var sentido: String = "",
    var constDate: String = "",
    var limDate: String = "",
    var atividade: String = "",
    var lat: Double? = null,
    var lon: Double? = null,
    var photoFile: String = "",
    var segmento: String = ""
)

object NcPdfParser {

    private val RODOVIA_REGEX = Pattern.compile(
        "\\b((?:SPA|SPD|SPI|SP)\\s*-?\\s*\\d{2,3}(?:/\\d{2,3})?)\\b",
        Pattern.CASE_INSENSITIVE
    )
    private val KM_REGEX = Pattern.compile(
        "\\b(?:km|KM|Km)\\s*:?\\s*(\\d{1,4})\\s*[+,.,]\\s*(\\d{1,3})\\b"
    )
    private val KM_ALT_REGEX = Pattern.compile(
        "\\b(?:km|KM|Km)\\s*:?\\s*(\\d{1,4})\\b"
    )
    private val COD_REGEX = Pattern.compile(
        "(?:C[oó]d\\.?|C[oó]digo|ID|Ficha|NC|Registro|Ocorr[eê]ncia)\\s*[:#-]?\\s*(\\d{4,10})",
        Pattern.CASE_INSENSITIVE
    )
    private val DATE_REGEX = Pattern.compile("\\b(\\d{2}/\\d{2}/\\d{4})\\b")
    private val SENTIDO_REGEX = Pattern.compile(
        "\\b(LESTE|OESTE|NORTE|SUL|INTERNO|EXTERNO|CRESCENTE|DECRESCENTE)\\b",
        Pattern.CASE_INSENSITIVE
    )
    private val LAT_LON_REGEX = Pattern.compile(
        "(-2[0-5]\\.\\d{4,8})\\s*[,;/\\s]+\\s*(-4[4-9]\\.\\d{4,8}|-5[0-3]\\.\\d{4,8})"
    )

    fun parsePdf(
        context: Context,
        pdfFile: File,
        outDir: File,
        docTitle: String,
        onProgress: (Int, Int) -> Unit
    ): JSONObject {
        PDFBoxResourceLoader.init(context.applicationContext)

        outDir.listFiles()?.forEach { it.delete() }
        val resultList = mutableListOf<ParsedNc>()

        PDDocument.load(pdfFile).use { doc ->
            val totalPages = doc.numberOfPages
            val stripper = PDFTextStripper()

            // Fallback PdfRenderer caso uma página não tenha imagem JPEG embutida separada
            val pfd = ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY)
            val renderer = PdfRenderer(pfd)

            for (p in 0 until totalPages) {
                stripper.startPage = p + 1
                stripper.endPage = p + 1
                val pageText = try {
                    stripper.getText(doc) ?: ""
                } catch (_: Exception) {
                    ""
                }

                val pdPage = doc.getPage(p)
                val photos = extractPageBitmaps(pdPage)

                // Verifica se a página possui múltiplas NCs (ex.: listagem SISF) ou 1 NC por página
                val blocks = splitIntoNcBlocks(pageText)

                if (blocks.size <= 1) {
                    val text = if (blocks.isNotEmpty()) blocks[0] else pageText
                    val nc = parseBlock(text, resultList.size + 1, p)
                    val savedName = saveBestPhoto(outDir, resultList.size, photos.firstOrNull(), renderer, p)
                    nc.photoFile = savedName
                    // Ignora páginas completamente vazias/capa sem dados nem foto relevante
                    if (isValidNc(nc, text)) {
                        resultList.add(nc)
                    }
                } else {
                    blocks.forEachIndexed { bi, blockText ->
                        val nc = parseBlock(blockText, resultList.size + 1, p)
                        val bmp = photos.getOrNull(bi)
                        val savedName = saveBestPhoto(outDir, resultList.size, bmp, renderer, p)
                        nc.photoFile = savedName
                        if (isValidNc(nc, blockText)) {
                            resultList.add(nc)
                        }
                    }
                }

                photos.forEach { if (!it.isRecycled) it.recycle() }
                onProgress(p + 1, totalPages)
            }

            renderer.close()
            pfd.close()
        }

        // Agrupa e numera segmentos automaticamente por Rodovia + Sentido
        val segments = mutableMapOf<String, MutableList<ParsedNc>>()
        for (nc in resultList) {
            val rod = if (nc.rodovia.isNotBlank()) nc.rodovia else "TRECHO"
            val sent = if (nc.sentido.isNotBlank()) nc.sentido.uppercase(Locale("pt", "BR")) else "GERAL"
            val key = "$rod|$sent"
            segments.getOrPut(key) { mutableListOf() }.add(nc)
        }

        val orderedNcs = mutableListOf<ParsedNc>()
        var segNum = 1
        segments.forEach { (key, list) ->
            val parts = key.split("|")
            val rod = parts[0]
            val sent = parts[1]
            // Leste/Sul costumam percorrer decrescente; Oeste/Norte crescente (ajuste visual)
            val descending = sent == "LESTE" || sent == "SUL" || sent == "DECRESCENTE"
            val sorted = if (descending) list.sortedByDescending { it.kmNum } else list.sortedBy { it.kmNum }

            val firstKm = sorted.firstOrNull { it.km.isNotBlank() }?.km ?: ""
            val lastKm = sorted.lastOrNull { it.km.isNotBlank() }?.km ?: ""
            val rangeTxt = if (firstKm.isNotBlank() && lastKm.isNotBlank() && firstKm != lastKm) {
                " (km ${firstKm.replace("+", ",")} → ${lastKm.replace("+", ",")})"
            } else if (firstKm.isNotBlank()) {
                " (km $firstKm)"
            } else {
                ""
            }
            val segLabel = "$segNum. $rod $sent$rangeTxt"
            sorted.forEach {
                it.segmento = segLabel
                orderedNcs.add(it)
            }
            segNum++
        }

        val arr = JSONArray()
        orderedNcs.forEachIndexed { idx, nc ->
            nc.index = idx + 1
            val o = JSONObject()
            o.put("id", idx)
            o.put("num", nc.index)
            o.put("pageIndex", nc.pageIndex)
            o.put("codigo", nc.codigo)
            o.put("rodovia", nc.rodovia.ifBlank { "Rodovia" })
            o.put("rodoviaNome", nc.rodoviaNome)
            o.put("km", nc.km.ifBlank { "—" })
            o.put("kmNum", nc.kmNum)
            o.put("sentido", nc.sentido.ifBlank { "GERAL" })
            o.put("constDate", nc.constDate)
            o.put("limDate", nc.limDate)
            o.put("atividade", nc.atividade.ifBlank { "Inspeção de campo (pág. ${nc.pageIndex + 1})" })
            o.put("lat", if (nc.lat != null) nc.lat else JSONObject.NULL)
            o.put("lon", if (nc.lon != null) nc.lon else JSONObject.NULL)
            o.put("photoFile", nc.photoFile)
            o.put("segmento", nc.segmento)
            arr.put(o)
        }

        val meta = JSONObject()
        meta.put("title", detectTitle(docTitle, resultList))
        meta.put("fileName", docTitle)
        meta.put("total", orderedNcs.size)
        meta.put("ncs", arr)

        File(outDir, "meta.json").writeText(meta.toString())
        return meta
    }

    private fun detectTitle(fileName: String, ncs: List<ParsedNc>): String {
        val lower = fileName.lowercase(Locale("pt", "BR"))
        return when {
            lower.contains("entrevias") || lower.contains("lote 28") || lower.contains("l28") -> "Entrevias • Lote 28"
            lower.contains("viapaulista") || lower.contains("lote 29") || lower.contains("l29") -> "ViaPaulista • Lote 29"
            ncs.any { it.rodovia.contains("322") } -> "Relatório • SP 322"
            else -> fileName.removeSuffix(".pdf").removeSuffix(".PDF").take(26)
        }
    }

    private fun isValidNc(nc: ParsedNc, text: String): Boolean {
        if (nc.codigo.isNotBlank() || nc.rodovia.isNotBlank() || nc.km.isNotBlank()) return true
        return text.trim().length > 15
    }

    private fun splitIntoNcBlocks(text: String): List<String> {
        val clean = text.replace("\r", "")
        if (clean.isBlank()) return emptyList()

        // Tenta dividir quando existem vários códigos de NC na mesma página
        val codMatches = mutableListOf<Int>()
        val m = COD_REGEX.matcher(clean)
        while (m.find()) {
            codMatches.add(m.start())
        }

        if (codMatches.size >= 2) {
            val blocks = mutableListOf<String>()
            for (i in codMatches.indices) {
                val start = (codMatches[i] - 80).coerceAtLeast(0)
                val end = if (i + 1 < codMatches.size) codMatches[i + 1] else clean.length
                val slice = clean.substring(start, end).trim()
                if (slice.length > 20) blocks.add(slice)
            }
            if (blocks.size >= 2) return blocks
        }

        return listOf(clean)
    }

    private fun parseBlock(text: String, num: Int, pageIndex: Int): ParsedNc {
        val nc = ParsedNc(index = num, pageIndex = pageIndex)
        val norm = text.replace("\\s+".toRegex(), " ").trim()

        val codM = COD_REGEX.matcher(norm)
        if (codM.find()) nc.codigo = codM.group(1) ?: ""

        val rodM = RODOVIA_REGEX.matcher(norm)
        if (rodM.find()) {
            nc.rodovia = (rodM.group(1) ?: "")
                .uppercase(Locale("pt", "BR"))
                .replace("-", " ")
                .replace("\\s+".toRegex(), " ")
                .trim()
        }

        val kmM = KM_REGEX.matcher(norm)
        if (kmM.find()) {
            val kmInt = kmM.group(1) ?: "0"
            val kmDecRaw = kmM.group(2) ?: "0"
            val kmDec = kmDecRaw.padEnd(3, '0').take(3)
            nc.km = "$kmInt+$kmDec"
            nc.kmNum = "$kmInt.$kmDec".toDoubleOrNull() ?: 0.0
        } else {
            val kmAlt = KM_ALT_REGEX.matcher(norm)
            if (kmAlt.find()) {
                val kmInt = kmAlt.group(1) ?: "0"
                nc.km = "$kmInt+000"
                nc.kmNum = kmInt.toDoubleOrNull() ?: 0.0
            }
        }

        val sentM = SENTIDO_REGEX.matcher(norm)
        if (sentM.find()) {
            val s = (sentM.group(1) ?: "").uppercase(Locale("pt", "BR"))
            nc.sentido = s
        }

        val dates = mutableListOf<String>()
        val dm = DATE_REGEX.matcher(norm)
        while (dm.find() && dates.size < 3) {
            dates.add(dm.group(1) ?: "")
        }
        if (dates.isNotEmpty()) nc.constDate = dates[0]
        if (dates.size >= 2) nc.limDate = dates[1]

        val llM = LAT_LON_REGEX.matcher(norm)
        if (llM.find()) {
            nc.lat = llM.group(1)?.toDoubleOrNull()
            nc.lon = llM.group(2)?.toDoubleOrNull()
        }

        // Tenta capturar nome da rodovia ou atividade descritiva
        val lines = text.split("\n").map { it.trim() }.filter { it.length > 6 }
        val actCandidate = lines.firstOrNull { line ->
            val l = line.lowercase(Locale("pt", "BR"))
            l.contains("limpeza") || l.contains("defensa") || l.contains("cerca") ||
                l.contains("árvore") || l.contains("arvore") || l.contains("galho") ||
                l.contains("reparo") || l.contains("pintura") || l.contains("buraco") ||
                l.contains("pavimento") || l.contains("drenagem") || l.contains("sinaliza") ||
                l.contains("roçada") || l.contains("rocada") || l.contains("eros") ||
                l.contains("placa") || l.contains("tapa") || l.contains("substitui")
        }
        nc.atividade = (actCandidate ?: lines.firstOrNull {
            !it.lowercase(Locale("pt", "BR")).startsWith("página") &&
                !it.lowercase(Locale("pt", "BR")).startsWith("sisf")
        } ?: "").take(140)

        val rodNameCandidate = lines.firstOrNull { line ->
            line.uppercase(Locale("pt", "BR")).contains("ROD ") ||
                line.uppercase(Locale("pt", "BR")).contains("RODOVIA ")
        }
        if (rodNameCandidate != null) {
            nc.rodoviaNome = rodNameCandidate.take(65).uppercase(Locale("pt", "BR"))
        }

        return nc
    }

    private fun extractPageBitmaps(page: PDPage): List<Bitmap> {
        val list = mutableListOf<Bitmap>()
        val resources = page.resources ?: return list
        for (name in resources.xObjectNames) {
            try {
                val xObj = resources.getXObject(name)
                if (xObj is PDImageXObject) {
                    val bmp = xObj.image
                    // Ignora ícones/logos pequenos do cabeçalho do PDF
                    if (bmp != null && bmp.width >= 220 && bmp.height >= 160) {
                        val ratio = bmp.width.toFloat() / bmp.height.toFloat()
                        if (ratio in 0.45f..2.6f) {
                            list.add(bmp)
                        } else {
                            bmp.recycle()
                        }
                    } else {
                        bmp?.recycle()
                    }
                }
            } catch (_: Exception) {
            }
        }
        // Ordena pelas maiores imagens primeiro (fotos reais de campo)
        return list.sortedByDescending { it.width * it.height }
    }

    private fun saveBestPhoto(
        outDir: File,
        ncIdx: Int,
        extracted: Bitmap?,
        renderer: PdfRenderer,
        pageIndex: Int
    ): String {
        val fileName = "nc_${ncIdx}.jpg"
        val outFile = File(outDir, fileName)

        if (extracted != null && !extracted.isRecycled) {
            val maxW = 1000
            val finalBmp = if (extracted.width > maxW) {
                val scale = maxW.toFloat() / extracted.width.toFloat()
                Bitmap.createScaledBitmap(
                    extracted,
                    maxW,
                    (extracted.height * scale).toInt().coerceAtLeast(1),
                    true
                )
            } else {
                extracted
            }
            outFile.outputStream().use { out ->
                finalBmp.compress(Bitmap.CompressFormat.JPEG, 82, out)
            }
            if (finalBmp !== extracted) finalBmp.recycle()
            return fileName
        }

        // Fallback: se o PDF não tinha imagem isolada, renderiza a página
        try {
            val page = renderer.openPage(pageIndex)
            val targetW = 900
            val scale = targetW.toFloat() / page.width.toFloat()
            val targetH = (page.height * scale).toInt().coerceAtLeast(1)
            val bmp = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
            bmp.eraseColor(Color.WHITE)
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            page.close()
            outFile.outputStream().use { out ->
                bmp.compress(Bitmap.CompressFormat.JPEG, 78, out)
            }
            bmp.recycle()
        } catch (_: Exception) {
        }
        return fileName
    }
}
