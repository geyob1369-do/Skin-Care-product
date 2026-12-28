package com.localskincare.data.remote

/** An error from the backend or the network. Status 0 means no HTTP response. */
class ApiException(
    val status: Int,
    override val message: String,
    val code: String? = null,
) : Exception(message) {
    val isUnauthorized: Boolean
        get() = status == 401
}
