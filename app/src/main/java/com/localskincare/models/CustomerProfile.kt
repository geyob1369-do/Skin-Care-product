package com.localskincare.models

import kotlinx.serialization.Serializable

/** The signed-in customer, using the fields returned by the backend. */
@Serializable
data class CustomerProfile(
    val id: Int,
    val fullName: String,
    val email: String,
    val phone: String? = null,
    val emailVerified: Boolean = false,
    val createdAt: String? = null,
) {
    val initials: String
        get() = fullName
            .split(" ")
            .filter { it.isNotBlank() }
            .take(2)
            .joinToString("") { part -> part.first().uppercase() }
            .ifBlank { "LS" }
}
