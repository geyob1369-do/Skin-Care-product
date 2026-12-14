package com.localskincare.models

/** Local profile details. No account or server connection exists yet. */
data class CustomerProfile(
    val fullName: String,
    val email: String,
    val phoneNumber: String,
    val location: String,
    val memberSince: String,
) {
    val initials: String
        get() = fullName
            .split(" ")
            .filter { it.isNotBlank() }
            .take(2)
            .joinToString("") { part -> part.first().uppercase() }
}
