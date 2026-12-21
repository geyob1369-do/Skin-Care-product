package com.localskincare.models

/** A catalog category from the backend. */
data class SkincareCategory(
    val id: Int,
    val name: String,
    val description: String? = null,
    val imageUrl: String? = null,
) {
    /** Short label shown on category cards, built from the category name. */
    val mark: String
        get() = name
            .split(" ")
            .filter { it.isNotBlank() }
            .take(2)
            .joinToString("") { part -> part.first().uppercase() }
            .ifBlank { "LS" }
}
