package com.localskincare.data.repository

import com.localskincare.data.remote.ApiException
import com.localskincare.data.remote.CartApi
import com.localskincare.data.remote.toModel
import com.localskincare.models.Cart
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class CartState(
    val isSignedIn: Boolean = false,
    val isLoading: Boolean = false,
    val isUpdating: Boolean = false,
    val cart: Cart = Cart.Empty,
    val error: String? = null,
) {
    val itemCount: Int
        get() = cart.totalItems
}

/**
 * Keeps the cart synchronized with the backend. The server response is the
 * source of truth after every read and every change.
 */
class CartRepository(
    private val api: CartApi,
    private val authRepository: AuthRepository,
    appScope: CoroutineScope,
) {
    private val _state = MutableStateFlow(CartState())
    val state: StateFlow<CartState> = _state.asStateFlow()

    private val scope = appScope

    init {
        appScope.launch {
            authRepository.session.collect { session ->
                when (session) {
                    is SessionState.SignedIn -> {
                        _state.update { it.copy(isSignedIn = true) }
                        refresh()
                    }
                    else -> _state.value = CartState(isSignedIn = false)
                }
            }
        }
    }

    fun quantityOf(productId: Int): Int =
        _state.value.cart.items.firstOrNull { it.productId == productId }?.quantity ?: 0

    /** Refreshes the cart outside a screen lifecycle, for example after checkout. */
    fun refreshInBackground() {
        scope.launch { refresh() }
    }

    suspend fun refresh() {
        if (!_state.value.isSignedIn) return
        _state.update { it.copy(isLoading = true, error = null) }
        try {
            val cart = api.cart().cart.toModel()
            _state.update { it.copy(isLoading = false, cart = cart, error = null) }
        } catch (err: ApiException) {
            _state.update { it.copy(isLoading = false, error = err.message) }
            authRepository.handleApiFailure(err)
        } catch (_: Exception) {
            _state.update {
                it.copy(isLoading = false, error = "Could not load your bag. Please try again.")
            }
        }
    }

    suspend fun addItem(productId: Int, quantity: Int): Cart =
        mutate { api.addItem(productId, quantity).cart.toModel() }

    suspend fun setQuantity(itemId: Int, quantity: Int): Cart =
        if (quantity <= 0) {
            removeItem(itemId)
        } else {
            mutate { api.updateItem(itemId, quantity).cart.toModel() }
        }

    suspend fun removeItem(itemId: Int): Cart =
        mutate { api.removeItem(itemId).cart.toModel() }

    suspend fun clear(): Cart = mutate { api.clear().cart.toModel() }

    private suspend fun mutate(action: suspend () -> Cart): Cart {
        if (!_state.value.isSignedIn) {
            throw ApiException(401, "Sign in to use your bag.")
        }
        _state.update { it.copy(isUpdating = true) }
        return try {
            val cart = action()
            _state.update { it.copy(isUpdating = false, cart = cart, error = null) }
            cart
        } catch (err: ApiException) {
            _state.update { it.copy(isUpdating = false) }
            authRepository.handleApiFailure(err)
            throw err
        } catch (err: Exception) {
            _state.update { it.copy(isUpdating = false) }
            throw err
        }
    }
}
