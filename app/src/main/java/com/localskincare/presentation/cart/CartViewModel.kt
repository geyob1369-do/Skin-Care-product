package com.localskincare.presentation.cart

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.localskincare.core.AppContainer
import com.localskincare.data.remote.ApiException
import com.localskincare.data.repository.CartRepository
import com.localskincare.data.repository.CartState
import com.localskincare.models.CartItem
import com.localskincare.models.Product
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** UI layer over the backend-synchronized cart. */
class CartViewModel(private val repository: CartRepository) : ViewModel() {
    val state: StateFlow<CartState> = repository.state

    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val messages: SharedFlow<String> = _messages.asSharedFlow()

    private val _pendingProductIds = MutableStateFlow<Set<Int>>(emptySet())
    val pendingProductIds: StateFlow<Set<Int>> = _pendingProductIds.asStateFlow()

    fun refresh() {
        viewModelScope.launch { repository.refresh() }
    }

    fun addToCart(product: Product, quantity: Int = 1) {
        if (quantity <= 0) return
        if (!repository.state.value.isSignedIn) {
            notify("Sign in to add items to your bag.")
            return
        }
        if (product.id in _pendingProductIds.value) return

        viewModelScope.launch {
            _pendingProductIds.update { it + product.id }
            try {
                val before = repository.quantityOf(product.id)
                repository.addItem(product.id, quantity)
                val added = repository.quantityOf(product.id) - before
                notify(
                    if (added > 0) {
                        "$added × ${product.name} added to your bag"
                    } else {
                        "Stock limit reached"
                    },
                )
            } catch (err: ApiException) {
                notify(
                    if (err.isUnauthorized) {
                        "Your session has expired. Please sign in again."
                    } else {
                        err.message
                    },
                )
            } catch (_: Exception) {
                notify("Could not update your bag. Please try again.")
            } finally {
                _pendingProductIds.update { it - product.id }
            }
        }
    }

    fun setQuantity(item: CartItem, quantity: Int) {
        viewModelScope.launch {
            try {
                repository.setQuantity(item.id, quantity)
            } catch (err: ApiException) {
                notify(
                    if (err.isUnauthorized) {
                        "Your session has expired. Please sign in again."
                    } else {
                        err.message
                    },
                )
            } catch (_: Exception) {
                notify("Could not update your bag. Please try again.")
            }
        }
    }

    fun removeItem(item: CartItem) {
        viewModelScope.launch {
            try {
                repository.removeItem(item.id)
            } catch (err: ApiException) {
                notify(
                    if (err.isUnauthorized) {
                        "Your session has expired. Please sign in again."
                    } else {
                        err.message
                    },
                )
            } catch (_: Exception) {
                notify("Could not update your bag. Please try again.")
            }
        }
    }

    private fun notify(message: String) {
        _messages.tryEmit(message)
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer { CartViewModel(container.cartRepository) }
        }
    }
}
