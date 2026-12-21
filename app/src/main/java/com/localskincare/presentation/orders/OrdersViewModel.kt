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
import com.localskincare.models.OrderSummary
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class OrdersUiState(
    val isLoading: Boolean = true,
    val isLoadingMore: Boolean = false,
    val error: String? = null,
    val orders: List<OrderSummary> = emptyList(),
    val page: Int = 1,
    val totalPages: Int = 1,
    val total: Int = 0,
)

class OrdersViewModel(
    private val repository: OrderRepository,
    private val authRepository: AuthRepository,
) : ViewModel() {
    val session: StateFlow<SessionState> = authRepository.session

    private val _state = MutableStateFlow(OrdersUiState())
    val state: StateFlow<OrdersUiState> = _state.asStateFlow()

    private var loadJob: Job? = null

    fun loadOrders() {
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            _state.update {
                it.copy(
                    isLoading = it.orders.isEmpty(),
                    isLoadingMore = false,
                    error = null,
                )
            }
            try {
                val page = repository.orders(page = 1, limit = PAGE_SIZE)
                _state.value = OrdersUiState(
                    isLoading = false,
                    error = null,
                    orders = page.items,
                    page = page.page,
                    totalPages = page.totalPages.coerceAtLeast(1),
                    total = page.total,
                )
            } catch (err: ApiException) {
                _state.update { it.copy(isLoading = false, error = err.message) }
            } catch (_: Exception) {
                _state.update {
                    it.copy(isLoading = false, error = "Could not load your orders. Please try again.")
                }
            }
        }
    }

    fun loadMore() {
        val current = _state.value
        if (current.isLoading || current.isLoadingMore || current.page >= current.totalPages) return

        loadJob = viewModelScope.launch {
            _state.update { it.copy(isLoadingMore = true, error = null) }
            try {
                val page = repository.orders(page = current.page + 1, limit = PAGE_SIZE)
                _state.update { state ->
                    val existingIds = state.orders.map { it.id }.toSet()
                    state.copy(
                        isLoadingMore = false,
                        orders = state.orders + page.items.filter { it.id !in existingIds },
                        page = page.page,
                        totalPages = page.totalPages.coerceAtLeast(1),
                        total = page.total,
                    )
                }
            } catch (err: ApiException) {
                _state.update { it.copy(isLoadingMore = false, error = err.message) }
            } catch (_: Exception) {
                _state.update {
                    it.copy(
                        isLoadingMore = false,
                        error = "Could not load more orders. Please try again.",
                    )
                }
            }
        }
    }

    companion object {
        private const val PAGE_SIZE = 10

        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                OrdersViewModel(container.orderRepository, container.authRepository)
            }
        }
    }
}
