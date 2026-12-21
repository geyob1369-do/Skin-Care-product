package com.localskincare.presentation.payment

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.localskincare.core.AppContainer
import com.localskincare.data.remote.ApiException
import com.localskincare.data.repository.AuthRepository
import com.localskincare.data.repository.OrderRepository
import com.localskincare.data.repository.PaymentRepository
import com.localskincare.data.repository.ReceiptFile
import com.localskincare.data.repository.SessionState
import com.localskincare.models.BankAccountInfo
import com.localskincare.models.OrderDetail
import com.localskincare.models.PaymentInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

const val MAX_RECEIPT_BYTES = 5 * 1024 * 1024

data class PaymentUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val notFound: Boolean = false,
    val order: OrderDetail? = null,
    val bankAccounts: List<BankAccountInfo> = emptyList(),
    val isLoadingAccounts: Boolean = false,
    val accountsError: String? = null,
    // Simulated online payment (demo only)
    val simulatedPaymentId: Int? = null,
    val simulatedNotice: String? = null,
    val isStartingSimulated: Boolean = false,
    val isCompletingSimulated: Boolean = false,
    val simulatedOutcome: String? = null,
    val simulatedMessage: String? = null,
    // Bank transfer form
    val selectedBankAccountId: Int? = null,
    val transactionReference: String = "",
    val receipt: ReceiptFile? = null,
    val bankError: String? = null,
    val referenceError: String? = null,
    val receiptError: String? = null,
    val isSubmittingTransfer: Boolean = false,
    val transferError: String? = null,
    val transferMessage: String? = null,
    // A payment created during this session (for receipt retries)
    val createdPayment: PaymentInfo? = null,
) {
    /** The payment that currently blocks the order (if any). */
    val activePayment: PaymentInfo?
        get() = order?.payments?.firstOrNull {
            it.status in setOf("pending", "submitted", "under_review", "paid")
        } ?: order?.payment?.takeIf {
            it.status in setOf("pending", "submitted", "under_review", "paid")
        }
}

class PaymentViewModel(
    private val orderId: Int,
    private val orderRepository: OrderRepository,
    private val paymentRepository: PaymentRepository,
    private val authRepository: AuthRepository,
) : ViewModel() {
    val session: StateFlow<SessionState> = authRepository.session

    private val _state = MutableStateFlow(PaymentUiState())
    val state: StateFlow<PaymentUiState> = _state.asStateFlow()

    fun load() {
        viewModelScope.launch {
            _state.update { it.copy(isLoading = it.order == null, error = null) }
            try {
                val order = orderRepository.order(orderId)
                _state.update { current ->
                    current.copy(
                        isLoading = false,
                        notFound = false,
                        error = null,
                        order = order,
                        transactionReference = current.transactionReference.ifBlank {
                            order.orderReference
                        },
                    )
                }
            } catch (err: ApiException) {
                if (err.status == 404) {
                    _state.update { it.copy(isLoading = false, notFound = true) }
                } else {
                    _state.update { it.copy(isLoading = false, error = err.message) }
                }
            } catch (_: Exception) {
                _state.update {
                    it.copy(isLoading = false, error = "Could not load this order. Please try again.")
                }
            }
        }
        loadBankAccounts()
    }

    fun refreshOrder() {
        viewModelScope.launch {
            try {
                val order = orderRepository.order(orderId)
                _state.update { it.copy(order = order, error = null) }
            } catch (_: Exception) {
                // Keep the current order; the screen can retry.
            }
        }
    }

    fun loadBankAccounts() {
        if (_state.value.isLoadingAccounts) return
        viewModelScope.launch {
            _state.update { it.copy(isLoadingAccounts = true, accountsError = null) }
            try {
                val accounts = paymentRepository.bankAccounts()
                _state.update { current ->
                    current.copy(
                        isLoadingAccounts = false,
                        accountsError = null,
                        bankAccounts = accounts,
                        selectedBankAccountId = current.selectedBankAccountId
                            ?.takeIf { id -> accounts.any { it.id == id } }
                            ?: accounts.firstOrNull()?.id,
                    )
                }
            } catch (err: ApiException) {
                _state.update {
                    it.copy(isLoadingAccounts = false, accountsError = err.message)
                }
            } catch (_: Exception) {
                _state.update {
                    it.copy(
                        isLoadingAccounts = false,
                        accountsError = "Could not load bank accounts. Please try again.",
                    )
                }
            }
        }
    }

    // ---------- Simulated payment (academic demonstration only) ----------

    fun startSimulatedPayment() {
        if (_state.value.isStartingSimulated || _state.value.isCompletingSimulated) return
        viewModelScope.launch {
            _state.update { it.copy(isStartingSimulated = true, simulatedMessage = null) }
            try {
                val response = paymentRepository.initiateSimulated(orderId)
                _state.update {
                    it.copy(
                        isStartingSimulated = false,
                        simulatedPaymentId = response.payment.id,
                        simulatedNotice = response.simulation?.notice
                            ?: "SIMULATED PAYMENT — academic demonstration only. No real money is transferred.",
                        simulatedOutcome = null,
                        simulatedMessage = null,
                    )
                }
            } catch (err: ApiException) {
                _state.update {
                    it.copy(isStartingSimulated = false, simulatedMessage = err.message)
                }
            } catch (_: Exception) {
                _state.update {
                    it.copy(
                        isStartingSimulated = false,
                        simulatedMessage = "Could not start the simulated payment. Please try again.",
                    )
                }
            }
        }
    }

    fun completeSimulatedPayment(result: String) {
        val paymentId = _state.value.simulatedPaymentId ?: return
        if (_state.value.isCompletingSimulated) return
        viewModelScope.launch {
            _state.update { it.copy(isCompletingSimulated = true, simulatedMessage = null) }
            try {
                val response = paymentRepository.completeSimulated(paymentId, result)
                if (response.outcome == "paid") {
                    _state.update {
                        it.copy(
                            isCompletingSimulated = false,
                            simulatedPaymentId = null,
                            simulatedOutcome = "paid",
                            simulatedMessage = "Simulated payment successful. No real money was transferred.",
                        )
                    }
                } else {
                    _state.update {
                        it.copy(
                            isCompletingSimulated = false,
                            simulatedPaymentId = null,
                            simulatedOutcome = "failed",
                            simulatedMessage = "Simulated payment failed. No real money was transferred. You can try again.",
                        )
                    }
                }
                refreshOrder()
            } catch (err: ApiException) {
                _state.update {
                    it.copy(isCompletingSimulated = false, simulatedMessage = err.message)
                }
            } catch (_: Exception) {
                _state.update {
                    it.copy(
                        isCompletingSimulated = false,
                        simulatedMessage = "Could not complete the simulated payment. Please try again.",
                    )
                }
            }
        }
    }

    fun clearSimulatedResult() {
        _state.update {
            it.copy(
                simulatedOutcome = null,
                simulatedMessage = null,
                simulatedPaymentId = null,
            )
        }
        refreshOrder()
    }

    // ---------- Bank transfer ----------

    fun selectBankAccount(id: Int) {
        _state.update { it.copy(selectedBankAccountId = id, bankError = null, transferError = null) }
    }

    fun onReferenceChange(value: String) {
        _state.update {
            it.copy(transactionReference = value, referenceError = null, transferError = null)
        }
    }

    fun onReceiptPicked(receipt: ReceiptFile) {
        _state.update { it.copy(receipt = receipt, receiptError = null, transferError = null) }
    }

    fun onReceiptError(message: String) {
        _state.update { it.copy(receiptError = message) }
    }

    fun submitBankTransfer() {
        val current = _state.value
        if (current.isSubmittingTransfer) return
        val account = current.bankAccounts.firstOrNull { it.id == current.selectedBankAccountId }
        val reference = current.transactionReference.trim()
        val receipt = current.receipt

        var hasErrors = false
        if (account == null) hasErrors = true
        if (reference.length < 3 || reference.length > 100) hasErrors = true
        if (receipt == null) hasErrors = true

        _state.update {
            it.copy(
                bankError = if (account == null) "Choose a bank account." else null,
                referenceError = if (reference.length < 3 || reference.length > 100) {
                    "Enter the transfer reference (3 to 100 characters)."
                } else {
                    null
                },
                receiptError = if (receipt == null) {
                    "Choose a receipt image (JPEG, PNG or WebP, max 5 MB)."
                } else {
                    null
                },
                transferError = null,
                transferMessage = null,
            )
        }
        if (hasErrors || account == null || receipt == null) return

        viewModelScope.launch {
            _state.update { it.copy(isSubmittingTransfer = true) }
            var payment: PaymentInfo? = null
            try {
                payment = paymentRepository.submitBankTransfer(
                    orderId = orderId,
                    bankName = account.bankName,
                    transactionReference = reference,
                )
                _state.update { it.copy(createdPayment = payment) }
                val updated = paymentRepository.uploadReceipt(payment.id, receipt)
                _state.update {
                    it.copy(
                        isSubmittingTransfer = false,
                        createdPayment = updated,
                        transferError = null,
                        transferMessage = "Receipt uploaded. The store will review your bank transfer.",
                    )
                }
                refreshOrder()
            } catch (err: ApiException) {
                if (payment != null) {
                    _state.update {
                        it.copy(
                            isSubmittingTransfer = false,
                            transferError = "Payment was recorded, but the receipt upload failed: ${err.message} Choose the receipt again and upload it.",
                        )
                    }
                    refreshOrder()
                } else {
                    _state.update {
                        it.copy(isSubmittingTransfer = false, transferError = err.message)
                    }
                }
            } catch (_: Exception) {
                val message = if (payment == null) {
                    "Could not submit the bank transfer. Please try again."
                } else {
                    "Payment was recorded, but the receipt upload failed. Choose the receipt again and upload it."
                }
                _state.update { it.copy(isSubmittingTransfer = false, transferError = message) }
                if (payment != null) refreshOrder()
            }
        }
    }

    /** Uploads (or replaces) the receipt for an existing bank transfer payment. */
    fun uploadReceiptForPayment(paymentId: Int) {
        val current = _state.value
        if (current.isSubmittingTransfer) return
        val receipt = current.receipt
        if (receipt == null) {
            _state.update {
                it.copy(receiptError = "Choose a receipt image (JPEG, PNG or WebP, max 5 MB).")
            }
            return
        }
        viewModelScope.launch {
            _state.update {
                it.copy(
                    isSubmittingTransfer = true,
                    receiptError = null,
                    transferError = null,
                    transferMessage = null,
                )
            }
            try {
                val updated = paymentRepository.uploadReceipt(paymentId, receipt)
                _state.update {
                    it.copy(
                        isSubmittingTransfer = false,
                        createdPayment = updated,
                        transferMessage = "Receipt uploaded. The store will review your bank transfer.",
                    )
                }
                refreshOrder()
            } catch (err: ApiException) {
                _state.update {
                    it.copy(
                        isSubmittingTransfer = false,
                        transferError = "Receipt upload failed: ${err.message}",
                    )
                }
            } catch (_: Exception) {
                _state.update {
                    it.copy(
                        isSubmittingTransfer = false,
                        transferError = "Receipt upload failed. Please try again.",
                    )
                }
            }
        }
    }

    companion object {
        fun factory(container: AppContainer, orderId: Int): ViewModelProvider.Factory =
            viewModelFactory {
                initializer {
                    PaymentViewModel(
                        orderId = orderId,
                        orderRepository = container.orderRepository,
                        paymentRepository = container.paymentRepository,
                        authRepository = container.authRepository,
                    )
                }
            }
    }
}
