package com.localskincare.presentation.orders

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.localskincare.core.AppContainer
import com.localskincare.data.remote.ApiException
import com.localskincare.data.repository.AuthRepository
import com.localskincare.data.repository.OrderRepository
import com.localskincare.data.repository.SessionState
import com.localskincare.models.OrderDetail
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class OrderDetailsUiState(
    val isLoading: Boolean = true,
    val isCancelling: Boolean = false,
    val error: String? = null,
    val notFound: Boolean = false,
    val order: OrderDetail? = null,
)

class OrderDetailsViewModel(
    private val repository: OrderRepository,
    private val authRepository: AuthRepository,
) : ViewModel() {
    val session: StateFlow<SessionState> = authRepository.session

    private val _state = MutableStateFlow(OrderDetailsUiState())
    val state: StateFlow<OrderDetailsUiState> = _state.asStateFlow()

    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val messages: SharedFlow<String> = _messages.asSharedFlow()

    fun loadOrder(orderId: Int) {
        viewModelScope.launch {
            _state.update { it.copy(isLoading = it.order == null, error = null) }
            try {
                val order = repository.order(orderId)
                _state.value = OrderDetailsUiState(isLoading = false, order = order)
            } catch (err: ApiException) {
                if (err.status == 404) {
                    _state.value = OrderDetailsUiState(isLoading = false, notFound = true)
                } else {
                    _state.update { it.copy(isLoading = false, error = err.message) }
                }
            } catch (_: Exception) {
                _state.update {
                    it.copy(isLoading = false, error = "Could not load this order. Please try again.")
                }
            }
        }
    }

    fun cancelOrder(orderId: Int) {
        if (_state.value.isCancelling) return
        viewModelScope.launch {
            _state.update { it.copy(isCancelling = true) }
            try {
                val order = repository.cancelOrder(orderId)
                _state.update { it.copy(isCancelling = false, order = order) }
                _messages.tryEmit("Order cancelled. Reserved items were released.")
            } catch (err: ApiException) {
                _state.update { it.copy(isCancelling = false) }
                _messages.tryEmit(
                    if (err.isUnauthorized) {
                        "Your session has expired. Please sign in again."
                    } else {
                        err.message
                    },
                )
            } catch (_: Exception) {
                _state.update { it.copy(isCancelling = false) }
                _messages.tryEmit("Could not cancel this order. Please try again.")
            }
        }
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                OrderDetailsViewModel(container.orderRepository, container.authRepository)
            }
        }
    }
}
