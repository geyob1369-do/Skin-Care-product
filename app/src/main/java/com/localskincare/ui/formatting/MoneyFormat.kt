package com.localskincare.ui.formatting

import java.text.NumberFormat
import java.util.Locale

fun formatEtb(amount: Int): String =
    "ETB ${NumberFormat.getIntegerInstance(Locale.US).format(amount)}"
