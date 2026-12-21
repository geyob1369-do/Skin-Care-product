package com.localskincare.core

/** Client-side form checks that mirror the backend validation rules. */
object FormValidation {
    private val EMAIL_PATTERN = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")
    private val PHONE_PATTERN = Regex("^\\+?[0-9\\s()-]{7,30}$")

    fun isValidEmail(value: String): Boolean = EMAIL_PATTERN.matches(value.trim())

    fun isValidPhone(value: String): Boolean {
        val trimmed = value.trim()
        val digits = trimmed.count { it.isDigit() }
        return trimmed.length <= 30 && PHONE_PATTERN.matches(trimmed) && digits in 7..15
    }

    fun passwordError(password: String): String? = when {
        password.isEmpty() -> "Enter your password."
        password.length < 8 -> "Password must be at least 8 characters."
        password.none { it.isLetter() } || password.none { it.isDigit() } ->
            "Password must contain at least one letter and one number."
        password.toByteArray(Charsets.UTF_8).size > 72 -> "Password is too long."
        else -> null
    }
}
