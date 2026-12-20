package com.johnata.vistoriatrecho

import org.json.JSONArray
import org.json.JSONObject
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory
import java.io.InputStream
import java.io.StringReader
import java.util.zip.ZipInputStream

object KmzParser {
    fun parseToJson(inputStream: InputStream, isKmz: Boolean): JSONObject {
        val kmlText = if (isKmz) extractKmlFromKmz(inputStream) else inputStream.bufferedReader().use { it.readText() }
        val lines = JSONArray()
        val points = JSONArray()

        if (kmlText.isNotBlank()) {
            val factory = XmlPullParserFactory.newInstance()
            factory.isNamespaceAware = false
            val parser = factory.newPullParser()
            parser.setInput(StringReader(kmlText))

            var eventType = parser.eventType
            var currentTag = ""
            var inPlacemark = false
            var inLineString = false
            var inPoint = false
            var pmName = ""
            val coordsBuf = StringBuilder()

            while (eventType != XmlPullParser.END_DOCUMENT) {
                when (eventType) {
                    XmlPullParser.START_TAG -> {
                        currentTag = parser.name ?: ""
                        when (currentTag) {
                            "Placemark" -> {
                                inPlacemark = true
                                pmName = ""
                            }
                            "LineString" -> {
                                inLineString = true
                                coordsBuf.clear()
                            }
                            "Point" -> {
                                inPoint = true
                                coordsBuf.clear()
                            }
                            "coordinates" -> coordsBuf.clear()
                        }
                    }
                    XmlPullParser.TEXT -> {
                        val txt = parser.text ?: ""
                        if (inPlacemark && currentTag == "name" && pmName.isBlank()) {
                            pmName = txt.trim()
                        } else if (currentTag == "coordinates") {
                            coordsBuf.append(txt)
                        }
                    }
                    XmlPullParser.END_TAG -> {
                        when (parser.name) {
                            "LineString" -> {
                                val pts = parseCoords(coordsBuf.toString())
                                if (pts.length() >= 2) {
                                    val o = JSONObject()
                                    o.put("name", pmName)
                                    o.put("coords", pts)
                                    lines.put(o)
                                }
                                inLineString = false
                            }
                            "Point" -> {
                                val pts = parseCoords(coordsBuf.toString())
                                if (pts.length() >= 1) {
                                    val first = pts.getJSONArray(0)
                                    val o = JSONObject()
                                    o.put("name", pmName)
                                    o.put("lat", first.getDouble(0))
                                    o.put("lon", first.getDouble(1))
                                    points.put(o)
                                }
                                inPoint = false
                            }
                            "Placemark" -> inPlacemark = false
                        }
                        currentTag = ""
                    }
                }
                eventType = parser.next()
            }
        }

        val out = JSONObject()
        out.put("lines", lines)
        out.put("points", points)
        return out
    }

    private fun extractKmlFromKmz(inputStream: InputStream): String {
        ZipInputStream(inputStream).use { zis ->
            var entry = zis.nextEntry
            while (entry != null) {
                if (entry.name.lowercase().endsWith(".kml")) {
                    return zis.bufferedReader().use { it.readText() }
                }
                entry = zis.nextEntry
            }
        }
        return ""
    }

    private fun parseCoords(raw: String): JSONArray {
        val arr = JSONArray()
        val tokens = raw.trim().split("\\s+".toRegex())
        // Subamostra se for uma malha enorme para manter o mapa liso offline
        val step = if (tokens.size > 500) tokens.size / 400 else 1
        var i = 0
        while (i < tokens.size) {
            val parts = tokens[i].split(",")
            if (parts.size >= 2) {
                val lon = parts[0].toDoubleOrNull()
                val lat = parts[1].toDoubleOrNull()
                if (lat != null && lon != null) {
                    val p = JSONArray()
                    p.put(lat)
                    p.put(lon)
                    arr.put(p)
                }
            }
            i += step
        }
        return arr
    }
}
