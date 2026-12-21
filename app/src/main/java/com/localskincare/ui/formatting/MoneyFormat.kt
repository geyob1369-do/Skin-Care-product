package com.localskincare.ui.formatting

import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Formats ETB amounts. Whole amounts show no decimals, like the original app. */
fun formatEtb(amount: Double): String {
    val isWhole = amount % 1.0 == 0.0
    val number = if (isWhole) {
        NumberFormat.getIntegerInstance(Locale.US).format(amount.toLong())
    } else {
        NumberFormat.getNumberInstance(Locale.US).apply {
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }.format(amount)
    }
    return "ETB $number"
}

fun formatEtb(amount: Int): String = formatEtb(amount.toDouble())

private fun parseBackendTimestamp(value: String?): Date? {
    if (value.isNullOrBlank()) return null
    // Backend timestamps are ISO-8601 UTC, for example 2026-12-18T12:00:00.000Z.
    val normalized = value.trim().substringBefore('.').substringBefore('+').removeSuffix("Z")
    if (normalized.length < 19) return null
    return try {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }.parse(normalized)
    } catch (_: Exception) {
        null
    }
}

fun formatDate(value: String?, pattern: String = "MMM d, yyyy"): String {
    val date = parseBackendTimestamp(value) ?: return value?.take(10).orEmpty()
    return SimpleDateFormat(pattern, Locale.US).format(date)
}

fun formatDateTime(value: String?): String = formatDate(value, "MMM d, yyyy · h:mm a")
