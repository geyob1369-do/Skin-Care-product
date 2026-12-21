package com.localskincare.presentation.checkout

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.localskincare.core.AppContainer
import com.localskincare.core.FormValidation
import com.localskincare.data.remote.ApiException
import com.localskincare.data.repository.AddressRepository
import com.localskincare.data.repository.AuthRepository
import com.localskincare.data.repository.CartRepository
import com.localskincare.data.repository.CartState
import com.localskincare.data.repository.OrderRepository
import com.localskincare.data.repository.SessionState
import com.localskincare.models.CustomerProfile
import com.localskincare.models.DeliveryInput
import com.localskincare.models.SavedAddress
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class DeliveryField {
    RecipientName,
    Phone,
    Region,
    City,
    Subcity,
    Woreda,
    Address,
    Instructions,
}

data class CheckoutForm(
    val recipientName: String = "",
    val phone: String = "",
    val region: String = "",
    val city: String = "",
    val subcity: String = "",
    val woreda: String = "",
    val address: String = "",
    val instructions: String = "",
)

data class CheckoutUiState(
    val form: CheckoutForm = CheckoutForm(),
    val fieldErrors: Map<DeliveryField, String> = emptyMap(),
    val isSubmitting: Boolean = false,
    val submitError: String? = null,
    val placedOrderId: Int? = null,
    val savedAddresses: List<SavedAddress> = emptyList(),
    val selectedAddressId: Int? = null,
    val isLoadingAddresses: Boolean = false,
)

class CheckoutViewModel(
    private val orderRepository: OrderRepository,
    private val cartRepository: CartRepository,
    private val authRepository: AuthRepository,
    private val addressRepository: AddressRepository,
) : ViewModel() {
    val session: StateFlow<SessionState> = authRepository.session
    val cartState: StateFlow<CartState> = cartRepository.state

    private val _state = MutableStateFlow(CheckoutUiState())
    val state: StateFlow<CheckoutUiState> = _state.asStateFlow()

    private var prefilled = false

    fun prefillFrom(customer: CustomerProfile) {
        if (prefilled) return
        prefilled = true
        _state.update { current ->
            current.copy(
                form = current.form.copy(
                    recipientName = current.form.recipientName.ifBlank { customer.fullName },
                    phone = current.form.phone.ifBlank { customer.phone.orEmpty() },
                ),
            )
        }
    }

    fun refreshCart() {
        viewModelScope.launch { cartRepository.refresh() }
    }

    /** Loads saved addresses and pre-selects the default one when the form is empty. */
    fun loadAddresses() {
        if (_state.value.isLoadingAddresses) return
        viewModelScope.launch {
            _state.update { it.copy(isLoadingAddresses = true) }
            try {
                val addresses = addressRepository.addresses()
                _state.update { current ->
                    val currentState = current.copy(
                        isLoadingAddresses = false,
                        savedAddresses = addresses,
                        selectedAddressId = current.selectedAddressId
                            ?.takeIf { id -> addresses.any { it.id == id } },
                    )
                    val shouldAutoSelect = currentState.selectedAddressId == null &&
                        currentState.form.address.isBlank()
                    if (shouldAutoSelect && addresses.isNotEmpty()) {
                        val preferred = addresses.firstOrNull { it.isDefault } ?: addresses.first()
                        currentState.withAddressApplied(preferred)
                    } else {
                        currentState
                    }
                }
            } catch (_: Exception) {
                _state.update { it.copy(isLoadingAddresses = false) }
            }
        }
    }

    /** Copies a saved address into the delivery form. */
    fun selectAddress(address: SavedAddress) {
        _state.update { it.withAddressApplied(address) }
    }

    private fun CheckoutUiState.withAddressApplied(address: SavedAddress): CheckoutUiState = copy(
        selectedAddressId = address.id,
        fieldErrors = emptyMap(),
        submitError = null,
        form = form.copy(
            recipientName = address.recipientName,
            phone = address.phone,
            region = address.region,
            city = address.city,
            subcity = address.subcity,
            woreda = address.woreda,
            address = address.address,
            instructions = address.instructions.orEmpty(),
        ),
    )

    fun onFieldChange(field: DeliveryField, value: String) {
        _state.update { current ->
            val form = when (field) {
                DeliveryField.RecipientName -> current.form.copy(recipientName = value)
                DeliveryField.Phone -> current.form.copy(phone = value)
                DeliveryField.Region -> current.form.copy(region = value)
                DeliveryField.City -> current.form.copy(city = value)
                DeliveryField.Subcity -> current.form.copy(subcity = value)
                DeliveryField.Woreda -> current.form.copy(woreda = value)
                DeliveryField.Address -> current.form.copy(address = value)
                DeliveryField.Instructions -> current.form.copy(instructions = value)
            }
            current.copy(
                form = form,
                selectedAddressId = null,
                fieldErrors = current.fieldErrors - field,
                submitError = null,
            )
        }
    }

    fun submit() {
        val current = _state.value
        if (current.isSubmitting) return

        val errors = validate(current.form)
        if (errors.isNotEmpty()) {
            _state.update { it.copy(fieldErrors = errors, submitError = null) }
            return
        }

        _state.update { it.copy(isSubmitting = true, submitError = null, fieldErrors = emptyMap()) }
        viewModelScope.launch {
            try {
                val form = current.form
                val order = orderRepository.checkout(
                    DeliveryInput(
                        recipientName = form.recipientName.trim(),
                        phone = form.phone.trim(),
                        region = form.region.trim(),
                        city = form.city.trim(),
                        subcity = form.subcity.trim(),
                        woreda = form.woreda.trim(),
                        address = form.address.trim(),
                        instructions = form.instructions.trim().takeIf { it.isNotEmpty() },
                    ),
                )
                _state.update { it.copy(isSubmitting = false, placedOrderId = order.id) }
                // The backend clears the cart only after the order is saved.
                cartRepository.refreshInBackground()
            } catch (err: ApiException) {
                // A failed checkout keeps the form and the backend cart untouched.
                _state.update { it.copy(isSubmitting = false, submitError = err.message) }
            } catch (_: Exception) {
                _state.update {
                    it.copy(
                        isSubmitting = false,
                        submitError = "Could not place your order. Please try again.",
                    )
                }
            }
        }
    }

    private fun validate(form: CheckoutForm): Map<DeliveryField, String> {
        val errors = mutableMapOf<DeliveryField, String>()

        val name = form.recipientName.trim()
        if (name.length < 2 || name.length > 150) {
            errors[DeliveryField.RecipientName] = "Enter the recipient's full name (2 to 150 characters)."
        }

        val phone = form.phone.trim()
        if (phone.isEmpty()) {
            errors[DeliveryField.Phone] = "Enter a phone number for delivery."
        } else if (!FormValidation.isValidPhone(phone)) {
            errors[DeliveryField.Phone] = "Enter a valid phone number (7 to 15 digits)."
        }

        fun requirePlace(value: String, field: DeliveryField, label: String) {
            val trimmed = value.trim()
            if (trimmed.length < 2 || trimmed.length > 100) {
                errors[field] = "Enter $label (2 to 100 characters)."
            }
        }
        requirePlace(form.region, DeliveryField.Region, "the region")
        requirePlace(form.city, DeliveryField.City, "the city")
        requirePlace(form.subcity, DeliveryField.Subcity, "the subcity")
        requirePlace(form.woreda, DeliveryField.Woreda, "the woreda")

        val address = form.address.trim()
        if (address.length < 5 || address.length > 500) {
            errors[DeliveryField.Address] = "Enter a delivery address (5 to 500 characters)."
        }

        if (form.instructions.trim().length > 500) {
            errors[DeliveryField.Instructions] = "Instructions must not be longer than 500 characters."
        }

        return errors
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                CheckoutViewModel(
                    orderRepository = container.orderRepository,
                    cartRepository = container.cartRepository,
                    authRepository = container.authRepository,
                    addressRepository = container.addressRepository,
                )
            }
        }
    }
}
