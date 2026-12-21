package com.localskincare.presentation.profile

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader

@Composable
fun AuthScreen(
    form: AuthFormState,
    notice: String?,
    onModeChange: (AuthMode) -> Unit,
    onFullNameChange: (String) -> Unit,
    onEmailChange: (String) -> Unit,
    onPhoneChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConfirmPasswordChange: (String) -> Unit,
    onSubmit: () -> Unit,
) {
    val isRegister = form.mode == AuthMode.Register

    ScreenFrame {
        ScreenHeader(
            eyebrow = "YOUR ACCOUNT",
            title = if (isRegister) "Create your account" else "Welcome back",
            description = if (isRegister) {
                "Join Luma Skin Care to save your bag and track every order."
            } else {
                "Sign in to shop, sync your bag and follow your orders."
            },
        )

        if (notice != null) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                color = MaterialTheme.colorScheme.errorContainer,
            ) {
                Text(
                    text = notice,
                    modifier = Modifier.padding(LocalSkincareSpacing.medium),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onErrorContainer,
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.small),
        ) {
            AuthModeTab(
                label = "Sign in",
                selected = !isRegister,
                onClick = { onModeChange(AuthMode.SignIn) },
                modifier = Modifier.weight(1f),
            )
            AuthModeTab(
                label = "Create account",
                selected = isRegister,
                onClick = { onModeChange(AuthMode.Register) },
                modifier = Modifier.weight(1f),
            )
        }

        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(24.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Column(
                modifier = Modifier.padding(LocalSkincareSpacing.medium),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (isRegister) {
                    AuthTextField(
                        value = form.fullName,
                        onValueChange = onFullNameChange,
                        label = "Full name",
                        error = form.fieldErrors[AuthField.FullName],
                    )
                }
                AuthTextField(
                    value = form.email,
                    onValueChange = onEmailChange,
                    label = "Email",
                    error = form.fieldErrors[AuthField.Email],
                    keyboardType = KeyboardType.Email,
                )
                if (isRegister) {
                    AuthTextField(
                        value = form.phone,
                        onValueChange = onPhoneChange,
                        label = "Phone (optional)",
                        error = form.fieldErrors[AuthField.Phone],
                        keyboardType = KeyboardType.Phone,
                    )
                }
                AuthTextField(
                    value = form.password,
                    onValueChange = onPasswordChange,
                    label = "Password",
                    error = form.fieldErrors[AuthField.Password],
                    keyboardType = KeyboardType.Password,
                    isPassword = true,
                )
                if (isRegister) {
                    AuthTextField(
                        value = form.confirmPassword,
                        onValueChange = onConfirmPasswordChange,
                        label = "Confirm password",
                        error = form.fieldErrors[AuthField.ConfirmPassword],
                        keyboardType = KeyboardType.Password,
                        isPassword = true,
                    )
                }

                if (form.error != null) {
                    Text(
                        text = form.error,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                }

                Button(
                    onClick = onSubmit,
                    enabled = !form.isSubmitting,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                    ),
                ) {
                    if (form.isSubmitting) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            color = MaterialTheme.colorScheme.onPrimary,
                            strokeWidth = 2.dp,
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(if (isRegister) "Creating account..." else "Signing in...")
                    } else {
                        Text(if (isRegister) "Create account" else "Sign in")
                    }
                }

                if (isRegister) {
                    Text(
                        text = "Use at least 8 characters with one letter and one number.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun AuthModeTab(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        modifier = modifier,
        shape = RoundedCornerShape(50),
        color = if (selected) {
            MaterialTheme.colorScheme.primary
        } else {
            MaterialTheme.colorScheme.surface
        },
        border = BorderStroke(
            1.dp,
            if (selected) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.outline
            },
        ),
    ) {
        Text(
            text = label,
            modifier = Modifier.padding(vertical = 12.dp),
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.titleSmall,
            color = if (selected) {
                MaterialTheme.colorScheme.onPrimary
            } else {
                MaterialTheme.colorScheme.onSurface
            },
        )
    }
}

@Composable
private fun AuthTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    error: String?,
    keyboardType: KeyboardType = KeyboardType.Text,
    isPassword: Boolean = false,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = Modifier.fillMaxWidth(),
        label = { Text(label) },
        singleLine = true,
        isError = error != null,
        supportingText = if (error != null) {
            { Text(text = error) }
        } else {
            null
        },
        shape = RoundedCornerShape(16.dp),
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        visualTransformation = if (isPassword) {
            PasswordVisualTransformation()
        } else {
            VisualTransformation.None
        },
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = MaterialTheme.colorScheme.surface,
            unfocusedContainerColor = MaterialTheme.colorScheme.surface,
            focusedBorderColor = MaterialTheme.colorScheme.primary,
            unfocusedBorderColor = MaterialTheme.colorScheme.outline,
            cursorColor = MaterialTheme.colorScheme.primary,
            focusedTextColor = MaterialTheme.colorScheme.onSurface,
            unfocusedTextColor = MaterialTheme.colorScheme.onSurface,
        ),
    )
}
