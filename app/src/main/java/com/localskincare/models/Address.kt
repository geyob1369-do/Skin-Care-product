package com.localskincare.models

/** A saved delivery address from `GET /api/users/me/addresses`. */
data class SavedAddress(
    val id: Int,
    val label: String?,
    val recipientName: String,
    val phone: String,
    val region: String,
    val city: String,
    val subcity: String,
    val woreda: String,
    val address: String,
    val instructions: String?,
    val isDefault: Boolean,
    val createdAt: String?,
) {
    val displayLabel: String
        get() = label?.takeIf { it.isNotBlank() } ?: "Delivery address"
}

/** Address form values sent to the address endpoints. */
data class AddressInput(
    val label: String?,
    val recipientName: String,
    val phone: String,
    val region: String,
    val city: String,
    val subcity: String,
    val woreda: String,
    val address: String,
    val instructions: String?,
    val isDefault: Boolean,
)

/** A demonstration bank account shown for manual bank transfer. */
data class BankAccountInfo(
    val id: Int,
    val bankName: String,
    val accountHolderName: String,
    val accountNumber: String,
    val instructions: String?,
)
