package com.localskincare.presentation.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.localskincare.core.AppContainer
import com.localskincare.core.FormValidation
import com.localskincare.data.remote.ApiException
import com.localskincare.data.repository.AuthRepository
import com.localskincare.data.repository.SessionState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class AuthMode { SignIn, Register }

enum class AuthField { FullName, Email, Phone, Password, ConfirmPassword }

enum class ProfileField { FullName, Phone }

data class ProfileEditState(
    val isSaving: Boolean = false,
    val saved: Boolean = false,
    val error: String? = null,
    val fieldErrors: Map<ProfileField, String> = emptyMap(),
)

data class AuthFormState(
    val mode: AuthMode = AuthMode.SignIn,
    val fullName: String = "",
    val email: String = "",
    val phone: String = "",
    val password: String = "",
    val confirmPassword: String = "",
    val isSubmitting: Boolean = false,
    val error: String? = null,
    val fieldErrors: Map<AuthField, String> = emptyMap(),
)

class SessionViewModel(private val authRepository: AuthRepository) : ViewModel() {
    val session: StateFlow<SessionState> = authRepository.session

    private val _form = MutableStateFlow(AuthFormState())
    val form: StateFlow<AuthFormState> = _form.asStateFlow()

    private val _profileEdit = MutableStateFlow(ProfileEditState())
    val profileEdit: StateFlow<ProfileEditState> = _profileEdit.asStateFlow()

    fun resetProfileEdit() {
        _profileEdit.value = ProfileEditState()
    }

    fun consumeProfileSaved() {
        _profileEdit.update { it.copy(saved = false) }
    }

    fun onProfileFieldErrorCleared(field: ProfileField) {
        _profileEdit.update {
            it.copy(fieldErrors = it.fieldErrors - field, error = null)
        }
    }

    /** Saves the edited name and phone number to the backend. */
    fun saveProfile(fullName: String, phone: String) {
        val current = _profileEdit.value
        if (current.isSaving) return

        val errors = mutableMapOf<ProfileField, String>()
        val name = fullName.trim()
        if (name.length < 2 || name.length > 150) {
            errors[ProfileField.FullName] = "Full name must be 2 to 150 characters."
        }
        val cleanedPhone = phone.trim()
        if (cleanedPhone.isNotEmpty() && !FormValidation.isValidPhone(cleanedPhone)) {
            errors[ProfileField.Phone] = "Enter a valid phone number (7 to 15 digits)."
        }
        if (errors.isNotEmpty()) {
            _profileEdit.update { it.copy(fieldErrors = errors, error = null) }
            return
        }

        _profileEdit.value = ProfileEditState(isSaving = true)
        viewModelScope.launch {
            try {
                authRepository.updateProfile(
                    fullName = name,
                    phone = cleanedPhone.takeIf { it.isNotEmpty() },
                )
                _profileEdit.value = ProfileEditState(saved = true)
            } catch (err: ApiException) {
                _profileEdit.value = ProfileEditState(error = err.message)
            } catch (_: Exception) {
                _profileEdit.value = ProfileEditState(
                    error = "Could not save your profile. Please try again.",
                )
            }
        }
    }

    fun setMode(mode: AuthMode) {
        if (_form.value.mode == mode) return
        _form.update {
            it.copy(
                mode = mode,
                password = "",
                confirmPassword = "",
                error = null,
                fieldErrors = emptyMap(),
            )
        }
    }

    fun onFullNameChange(value: String) = updateField(AuthField.FullName) { it.copy(fullName = value) }

    fun onEmailChange(value: String) = updateField(AuthField.Email) { it.copy(email = value) }

    fun onPhoneChange(value: String) = updateField(AuthField.Phone) { it.copy(phone = value) }

    fun onPasswordChange(value: String) = updateField(AuthField.Password) { it.copy(password = value) }

    fun onConfirmPasswordChange(value: String) =
        updateField(AuthField.ConfirmPassword) { it.copy(confirmPassword = value) }

    private fun updateField(field: AuthField, transform: (AuthFormState) -> AuthFormState) {
        _form.update { current ->
            transform(current).copy(
                fieldErrors = current.fieldErrors - field,
                error = null,
            )
        }
    }

    fun submit() {
        val current = _form.value
        if (current.isSubmitting) return

        val errors = validate(current)
        if (errors.isNotEmpty()) {
            _form.update { it.copy(fieldErrors = errors, error = null) }
            return
        }

        _form.update { it.copy(isSubmitting = true, error = null, fieldErrors = emptyMap()) }
        viewModelScope.launch {
            try {
                if (current.mode == AuthMode.SignIn) {
                    authRepository.login(current.email, current.password)
                } else {
                    authRepository.register(
                        fullName = current.fullName,
                        email = current.email,
                        phone = current.phone,
                        password = current.password,
                    )
                }
                // Clear the form, including the password fields.
                _form.value = AuthFormState()
            } catch (err: ApiException) {
                _form.update { it.copy(isSubmitting = false, error = err.message) }
            } catch (_: Exception) {
                _form.update {
                    it.copy(
                        isSubmitting = false,
                        error = "Something went wrong. Please try again.",
                    )
                }
            }
        }
    }

    fun logout() {
        authRepository.logout()
        _form.value = AuthFormState()
    }

    private fun validate(form: AuthFormState): Map<AuthField, String> {
        val errors = mutableMapOf<AuthField, String>()

        if (form.email.trim().isEmpty()) {
            errors[AuthField.Email] = "Enter your email address."
        } else if (!FormValidation.isValidEmail(form.email)) {
            errors[AuthField.Email] = "Enter a valid email address."
        }

        if (form.mode == AuthMode.SignIn) {
            if (form.password.isEmpty()) errors[AuthField.Password] = "Enter your password."
            return errors
        }

        val name = form.fullName.trim()
        if (name.length < 2 || name.length > 150) {
            errors[AuthField.FullName] = "Full name must be 2 to 150 characters."
        }

        val phone = form.phone.trim()
        if (phone.isNotEmpty() && !FormValidation.isValidPhone(phone)) {
            errors[AuthField.Phone] = "Enter a valid phone number (7 to 15 digits)."
        }

        FormValidation.passwordError(form.password)?.let { errors[AuthField.Password] = it }

        if (form.confirmPassword != form.password) {
            errors[AuthField.ConfirmPassword] = "Passwords do not match."
        }
        return errors
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer { SessionViewModel(container.authRepository) }
        }
    }
}
