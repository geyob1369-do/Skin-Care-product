package com.localskincare.data.repository

import com.localskincare.data.local.SessionStore
import com.localskincare.data.local.StoredSession
import com.localskincare.data.remote.ApiException
import com.localskincare.data.remote.AuthApi
import com.localskincare.data.remote.AuthResponseDto
import com.localskincare.data.remote.LoginRequestDto
import com.localskincare.data.remote.RegisterRequestDto
import com.localskincare.data.remote.UpdateProfileRequestDto
import com.localskincare.data.remote.toModel
import com.localskincare.models.CustomerProfile
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

sealed interface SessionState {
    data object Restoring : SessionState
    data class SignedOut(val notice: String? = null) : SessionState
    data class SignedIn(val customer: CustomerProfile) : SessionState
}

private const val SESSION_EXPIRED_NOTICE = "Your session has expired. Please sign in again."

/**
 * Owns the customer session: login, registration, logout and expired/invalid
 * token handling. The token and cached profile are kept in [SessionStore].
 */
class AuthRepository(
    private val api: AuthApi,
    private val sessionStore: SessionStore,
    private val appScope: CoroutineScope,
) {
    private val _session = MutableStateFlow<SessionState>(
        sessionStore.session?.let { SessionState.SignedIn(it.customer) }
            ?: SessionState.SignedOut(null),
    )
    val session: StateFlow<SessionState> = _session.asStateFlow()

    private val unauthorizedMutex = Mutex()

    /** Checks a stored session with the backend in the background. */
    fun restoreSession() {
        val stored = sessionStore.session ?: return
        appScope.launch {
            try {
                val fresh = api.me().customer.toModel()
                val updated = StoredSession(stored.token, fresh)
                sessionStore.save(updated)
                _session.value = SessionState.SignedIn(fresh)
            } catch (err: ApiException) {
                if (err.isUnauthorized) {
                    onUnauthorized()
                }
                // A network error keeps the cached session so the app still opens.
            } catch (_: Exception) {
                // Keep the cached session on unexpected errors.
            }
        }
    }

    suspend fun login(email: String, password: String): CustomerProfile {
        val response = api.login(LoginRequestDto(email = email.trim(), password = password))
        return persist(response)
    }

    suspend fun register(
        fullName: String,
        email: String,
        phone: String?,
        password: String,
    ): CustomerProfile {
        val response = api.register(
            RegisterRequestDto(
                fullName = fullName.trim(),
                email = email.trim(),
                phone = phone?.trim()?.takeIf { it.isNotEmpty() },
                password = password,
            ),
        )
        return persist(response)
    }

    /** Updates the customer's name and phone and stores the fresh profile. */
    suspend fun updateProfile(fullName: String, phone: String?): CustomerProfile {
        val token = sessionStore.session?.token
            ?: throw ApiException(401, "Your session has expired. Please sign in again.")
        val customer = try {
            api.updateProfile(
                UpdateProfileRequestDto(
                    fullName = fullName.trim(),
                    phone = phone?.trim()?.takeIf { it.isNotEmpty() },
                ),
            ).customer.toModel()
        } catch (err: ApiException) {
            handleApiFailure(err)
            throw err
        }
        sessionStore.save(StoredSession(token = token, customer = customer))
        _session.value = SessionState.SignedIn(customer)
        return customer
    }

    private fun persist(response: AuthResponseDto): CustomerProfile {
        val customer = response.customer.toModel()
        sessionStore.save(StoredSession(token = response.token, customer = customer))
        _session.value = SessionState.SignedIn(customer)
        return customer
    }

    fun logout() {
        sessionStore.clear()
        _session.value = SessionState.SignedOut(null)
    }

    /** Clears an expired or invalid session after any authenticated request returns 401. */
    suspend fun handleApiFailure(err: ApiException) {
        if (err.isUnauthorized) {
            onUnauthorized()
        }
    }

    private suspend fun onUnauthorized() {
        unauthorizedMutex.withLock {
            val current = _session.value
            if (current is SessionState.SignedIn) {
                sessionStore.clear()
                _session.value = SessionState.SignedOut(SESSION_EXPIRED_NOTICE)
            }
        }
    }
}
