package com.localskincare.presentation.addresses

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
import com.localskincare.data.repository.SessionState
import com.localskincare.models.AddressInput
import com.localskincare.models.SavedAddress
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class AddressField {
    Label,
    RecipientName,
    Phone,
    Region,
    City,
    Subcity,
    Woreda,
    Address,
    Instructions,
}

data class AddressFormState(
    val label: String = "",
    val recipientName: String = "",
    val phone: String = "",
    val region: String = "",
    val city: String = "",
    val subcity: String = "",
    val woreda: String = "",
    val address: String = "",
    val instructions: String = "",
    val isDefault: Boolean = false,
)

data class AddressesUiState(
    val isLoading: Boolean = true,
    val addresses: List<SavedAddress> = emptyList(),
    val error: String? = null,
    val formVisible: Boolean = false,
    val editingId: Int? = null,
    val form: AddressFormState = AddressFormState(),
    val fieldErrors: Map<AddressField, String> = emptyMap(),
    val isSaving: Boolean = false,
    val formError: String? = null,
    val busyAddressId: Int? = null,
)

class AddressesViewModel(
    private val repository: AddressRepository,
    private val authRepository: AuthRepository,
) : ViewModel() {
    val session: StateFlow<SessionState> = authRepository.session

    private val _state = MutableStateFlow(AddressesUiState())
    val state: StateFlow<AddressesUiState> = _state.asStateFlow()

    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val messages: SharedFlow<String> = _messages.asSharedFlow()

    fun load() {
        viewModelScope.launch {
            _state.update { it.copy(isLoading = it.addresses.isEmpty(), error = null) }
            try {
                val addresses = repository.addresses()
                _state.update { it.copy(isLoading = false, addresses = addresses, error = null) }
            } catch (err: ApiException) {
                _state.update { it.copy(isLoading = false, error = err.message) }
            } catch (_: Exception) {
                _state.update {
                    it.copy(
                        isLoading = false,
                        error = "Could not load your addresses. Please try again.",
                    )
                }
            }
        }
    }

    fun openAddForm() {
        _state.update {
            it.copy(
                formVisible = true,
                editingId = null,
                form = AddressFormState(isDefault = it.addresses.isEmpty()),
                fieldErrors = emptyMap(),
                formError = null,
            )
        }
    }

    fun openEditForm(address: SavedAddress) {
        _state.update {
            it.copy(
                formVisible = true,
                editingId = address.id,
                form = AddressFormState(
                    label = address.label.orEmpty(),
                    recipientName = address.recipientName,
                    phone = address.phone,
                    region = address.region,
                    city = address.city,
                    subcity = address.subcity,
                    woreda = address.woreda,
                    address = address.address,
                    instructions = address.instructions.orEmpty(),
                    isDefault = address.isDefault,
                ),
                fieldErrors = emptyMap(),
                formError = null,
            )
        }
    }

    fun closeForm() {
        _state.update { it.copy(formVisible = false, formError = null, fieldErrors = emptyMap()) }
    }

    fun onFieldChange(field: AddressField, value: String) {
        _state.update { current ->
            val form = when (field) {
                AddressField.Label -> current.form.copy(label = value)
                AddressField.RecipientName -> current.form.copy(recipientName = value)
                AddressField.Phone -> current.form.copy(phone = value)
                AddressField.Region -> current.form.copy(region = value)
                AddressField.City -> current.form.copy(city = value)
                AddressField.Subcity -> current.form.copy(subcity = value)
                AddressField.Woreda -> current.form.copy(woreda = value)
                AddressField.Address -> current.form.copy(address = value)
                AddressField.Instructions -> current.form.copy(instructions = value)
            }
            current.copy(
                form = form,
                fieldErrors = current.fieldErrors - field,
                formError = null,
            )
        }
    }

    fun onDefaultChange(value: Boolean) {
        _state.update { it.copy(form = it.form.copy(isDefault = value), formError = null) }
    }

    fun saveForm() {
        val current = _state.value
        if (current.isSaving) return

        val errors = validate(current.form)
        if (errors.isNotEmpty()) {
            _state.update { it.copy(fieldErrors = errors, formError = null) }
            return
        }

        _state.update { it.copy(isSaving = true, formError = null, fieldErrors = emptyMap()) }
        viewModelScope.launch {
            try {
                val form = current.form
                val input = AddressInput(
                    label = form.label.trim().takeIf { it.isNotEmpty() },
                    recipientName = form.recipientName.trim(),
                    phone = form.phone.trim(),
                    region = form.region.trim(),
                    city = form.city.trim(),
                    subcity = form.subcity.trim(),
                    woreda = form.woreda.trim(),
                    address = form.address.trim(),
                    instructions = form.instructions.trim().takeIf { it.isNotEmpty() },
                    isDefault = form.isDefault,
                )
                val editingId = current.editingId
                if (editingId == null) {
                    repository.create(input)
                    _messages.tryEmit("Address saved.")
                } else {
                    val existing = current.addresses.firstOrNull { it.id == editingId }
                    val defaultFlag = when {
                        form.isDefault && existing?.isDefault != true -> true
                        else -> null
                    }
                    repository.update(editingId, input, isDefault = defaultFlag)
                    _messages.tryEmit("Address updated.")
                }
                _state.update { it.copy(isSaving = false, formVisible = false) }
                reload()
            } catch (err: ApiException) {
                _state.update { it.copy(isSaving = false, formError = err.message) }
            } catch (_: Exception) {
                _state.update {
                    it.copy(
                        isSaving = false,
                        formError = "Could not save the address. Please try again.",
                    )
                }
            }
        }
    }

    fun setDefault(address: SavedAddress) {
        if (_state.value.busyAddressId != null) return
        viewModelScope.launch {
            _state.update { it.copy(busyAddressId = address.id) }
            try {
                repository.setDefault(address.id, address.toInput())
                _state.update { it.copy(busyAddressId = null) }
                _messages.tryEmit("Default address updated.")
                reload()
            } catch (err: ApiException) {
                _state.update { it.copy(busyAddressId = null) }
                _messages.tryEmit(err.message)
            } catch (_: Exception) {
                _state.update { it.copy(busyAddressId = null) }
                _messages.tryEmit("Could not update the default address. Please try again.")
            }
        }
    }

    fun deleteAddress(address: SavedAddress) {
        if (_state.value.busyAddressId != null) return
        viewModelScope.launch {
            _state.update { it.copy(busyAddressId = address.id) }
            try {
                repository.delete(address.id)
                _state.update { it.copy(busyAddressId = null) }
                _messages.tryEmit("Address deleted.")
                reload()
            } catch (err: ApiException) {
                _state.update { it.copy(busyAddressId = null) }
                _messages.tryEmit(err.message)
            } catch (_: Exception) {
                _state.update { it.copy(busyAddressId = null) }
                _messages.tryEmit("Could not delete the address. Please try again.")
            }
        }
    }

    private fun reload() {
        viewModelScope.launch {
            try {
                val addresses = repository.addresses()
                _state.update { it.copy(addresses = addresses, error = null) }
            } catch (_: Exception) {
                // Keep the current list; the next screen resume tries again.
            }
        }
    }

    private fun SavedAddress.toInput(): AddressInput = AddressInput(
        label = label,
        recipientName = recipientName,
        phone = phone,
        region = region,
        city = city,
        subcity = subcity,
        woreda = woreda,
        address = address,
        instructions = instructions,
        isDefault = isDefault,
    )

    private fun validate(form: AddressFormState): Map<AddressField, String> {
        val errors = mutableMapOf<AddressField, String>()

        if (form.label.trim().length > 50) {
            errors[AddressField.Label] = "Label must not be longer than 50 characters."
        }

        val name = form.recipientName.trim()
        if (name.length < 2 || name.length > 150) {
            errors[AddressField.RecipientName] = "Enter the recipient's full name (2 to 150 characters)."
        }

        val phone = form.phone.trim()
        if (phone.isEmpty()) {
            errors[AddressField.Phone] = "Enter a phone number for delivery."
        } else if (!FormValidation.isValidPhone(phone)) {
            errors[AddressField.Phone] = "Enter a valid phone number (7 to 15 digits)."
        }

        fun requirePlace(value: String, field: AddressField, label: String) {
            val trimmed = value.trim()
            if (trimmed.length < 2 || trimmed.length > 100) {
                errors[field] = "Enter $label (2 to 100 characters)."
            }
        }
        requirePlace(form.region, AddressField.Region, "the region")
        requirePlace(form.city, AddressField.City, "the city")
        requirePlace(form.subcity, AddressField.Subcity, "the subcity")
        requirePlace(form.woreda, AddressField.Woreda, "the woreda")

        val address = form.address.trim()
        if (address.length < 5 || address.length > 500) {
            errors[AddressField.Address] = "Enter a delivery address (5 to 500 characters)."
        }

        if (form.instructions.trim().length > 500) {
            errors[AddressField.Instructions] = "Instructions must not be longer than 500 characters."
        }

        return errors
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer {
                AddressesViewModel(container.addressRepository, container.authRepository)
            }
        }
    }
}
