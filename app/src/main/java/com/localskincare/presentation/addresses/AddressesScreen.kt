package com.localskincare.presentation.addresses

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.data.repository.SessionState
import com.localskincare.models.SavedAddress
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.components.SnackbarMessages

@Composable
fun AddressesScreen(
    viewModel: AddressesViewModel,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
) {
    val session by viewModel.session.collectAsState()
    val state by viewModel.state.collectAsState()
    val isSignedIn = session is SessionState.SignedIn
    val snackbarHostState = remember { SnackbarHostState() }
    var pendingDelete by remember { mutableStateOf<SavedAddress?>(null) }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        if (isSignedIn) viewModel.load()
    }
    SnackbarMessages(messages = viewModel.messages, snackbarHostState = snackbarHostState)

    Box(modifier = Modifier.fillMaxSize()) {
        if (state.formVisible) {
            AddressForm(
                state = state,
                onFieldChange = viewModel::onFieldChange,
                onDefaultChange = viewModel::onDefaultChange,
                onSave = viewModel::saveForm,
                onCancel = viewModel::closeForm,
            )
        } else {
            ScreenFrame {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Go back",
                            tint = MaterialTheme.colorScheme.primary,
                        )
                    }
                    Text(
                        text = "Saved addresses",
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onBackground,
                    )
                }
                ScreenHeader(
                    eyebrow = "DELIVERY",
                    title = "Saved addresses",
                    description = "Save the places you order to and pick one at checkout.",
                )
                when {
                    !isSignedIn -> {
                        EmptyStateCard(
                            icon = Icons.Filled.LocationOn,
                            title = "Sign in to save addresses",
                            message = "Sign in or create an account to save delivery addresses.",
                            actionLabel = "Go to profile",
                            onAction = onSignIn,
                        )
                    }
                    state.isLoading && state.addresses.isEmpty() -> {
                        LoadingStateCard("Loading your addresses...")
                    }
                    state.error != null && state.addresses.isEmpty() -> {
                        ErrorStateCard(
                            message = state.error.orEmpty(),
                            onRetry = viewModel::load,
                        )
                    }
                    state.addresses.isEmpty() -> {
                        EmptyStateCard(
                            icon = Icons.Filled.LocationOn,
                            title = "No saved addresses yet",
                            message = "Add an address now and it will be ready for your next checkout.",
                            actionLabel = "Add address",
                            onAction = viewModel::openAddForm,
                        )
                    }
                    else -> {
                        Column(verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium)) {
                            state.addresses.forEach { address ->
                                AddressCard(
                                    address = address,
                                    isBusy = state.busyAddressId == address.id,
                                    onSetDefault = { viewModel.setDefault(address) },
                                    onEdit = { viewModel.openEditForm(address) },
                                    onDelete = { pendingDelete = address },
                                )
                            }
                            Button(
                                onClick = viewModel::openAddForm,
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(16.dp),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = MaterialTheme.colorScheme.primary,
                                ),
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Add,
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp),
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Add address")
                            }
                        }
                    }
                }
            }
        }
        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = LocalSkincareSpacing.medium, vertical = 8.dp),
        )
    }

    pendingDelete?.let { address ->
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            containerColor = MaterialTheme.colorScheme.surface,
            title = {
                Text(
                    text = "Delete this address?",
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            },
            text = {
                Text(
                    text = "“${address.displayLabel}” will be removed from your saved addresses. Past orders keep their delivery details.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        pendingDelete = null
                        viewModel.deleteAddress(address)
                    },
                ) {
                    Text("Delete", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDelete = null }) {
                    Text(
                        text = "Keep address",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
    }
}

@Composable
private fun AddressCard(
    address: SavedAddress,
    isBusy: Boolean,
    onSetDefault: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            width = if (address.isDefault) 1.5.dp else 1.dp,
            color = if (address.isDefault) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.outline
            },
        ),
    ) {
        Column(
            modifier = Modifier.padding(LocalSkincareSpacing.medium),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = address.displayLabel,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f),
                )
                if (address.isDefault) {
                    Surface(
                        shape = RoundedCornerShape(50),
                        color = MaterialTheme.colorScheme.primaryContainer,
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Filled.CheckCircle,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                text = "Default",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                }
            }
            Text(
                text = "${address.recipientName} · ${address.phone}",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = "${address.address}, ${address.subcity}, ${address.woreda}, ${address.city}, ${address.region}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            address.instructions
                ?.takeIf { it.isNotBlank() }
                ?.let { instructions ->
                    Text(
                        text = "Instructions: $instructions",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 4.dp)
                    .height(1.dp)
                    .background(MaterialTheme.colorScheme.outline),
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!address.isDefault) {
                    TextButton(onClick = onSetDefault, enabled = !isBusy) {
                        Text("Set as default", color = MaterialTheme.colorScheme.primary)
                    }
                }
                Spacer(modifier = Modifier.weight(1f))
                TextButton(onClick = onEdit, enabled = !isBusy) {
                    Text("Edit", color = MaterialTheme.colorScheme.primary)
                }
                TextButton(onClick = onDelete, enabled = !isBusy) {
                    Text("Delete", color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}

@Composable
private fun AddressForm(
    state: AddressesUiState,
    onFieldChange: (AddressField, String) -> Unit,
    onDefaultChange: (Boolean) -> Unit,
    onSave: () -> Unit,
    onCancel: () -> Unit,
) {
    val isEditing = state.editingId != null
    ScreenFrame {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(22.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Column(
                modifier = Modifier.padding(LocalSkincareSpacing.medium),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = if (isEditing) "EDIT ADDRESS" else "NEW ADDRESS",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.tertiary,
                )
                AddressTextField(
                    value = state.form.label,
                    onValueChange = { onFieldChange(AddressField.Label, it) },
                    label = "Label (optional, for example Home)",
                    error = state.fieldErrors[AddressField.Label],
                )
                AddressTextField(
                    value = state.form.recipientName,
                    onValueChange = { onFieldChange(AddressField.RecipientName, it) },
                    label = "Recipient full name",
                    error = state.fieldErrors[AddressField.RecipientName],
                )
                AddressTextField(
                    value = state.form.phone,
                    onValueChange = { onFieldChange(AddressField.Phone, it) },
                    label = "Phone number",
                    error = state.fieldErrors[AddressField.Phone],
                    keyboardType = KeyboardType.Phone,
                )
                AddressTextField(
                    value = state.form.region,
                    onValueChange = { onFieldChange(AddressField.Region, it) },
                    label = "Region",
                    error = state.fieldErrors[AddressField.Region],
                )
                AddressTextField(
                    value = state.form.city,
                    onValueChange = { onFieldChange(AddressField.City, it) },
                    label = "City",
                    error = state.fieldErrors[AddressField.City],
                )
                AddressTextField(
                    value = state.form.subcity,
                    onValueChange = { onFieldChange(AddressField.Subcity, it) },
                    label = "Subcity",
                    error = state.fieldErrors[AddressField.Subcity],
                )
                AddressTextField(
                    value = state.form.woreda,
                    onValueChange = { onFieldChange(AddressField.Woreda, it) },
                    label = "Woreda",
                    error = state.fieldErrors[AddressField.Woreda],
                )
                AddressTextField(
                    value = state.form.address,
                    onValueChange = { onFieldChange(AddressField.Address, it) },
                    label = "Specific address",
                    error = state.fieldErrors[AddressField.Address],
                    singleLine = false,
                )
                AddressTextField(
                    value = state.form.instructions,
                    onValueChange = { onFieldChange(AddressField.Instructions, it) },
                    label = "Delivery instructions (optional)",
                    error = state.fieldErrors[AddressField.Instructions],
                    singleLine = false,
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Checkbox(
                        checked = state.form.isDefault,
                        onCheckedChange = onDefaultChange,
                        enabled = !state.isSaving,
                    )
                    Text(
                        text = "Use as my default delivery address",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                }
                if (state.formError != null) {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(14.dp),
                        color = MaterialTheme.colorScheme.errorContainer,
                    ) {
                        Text(
                            text = state.formError,
                            modifier = Modifier.padding(12.dp),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                        )
                    }
                }
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OutlinedButton(
                onClick = onCancel,
                enabled = !state.isSaving,
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = MaterialTheme.colorScheme.primary,
                ),
            ) {
                Text("Cancel")
            }
            Button(
                onClick = onSave,
                enabled = !state.isSaving,
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.primary,
                ),
            ) {
                if (state.isSaving) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        color = MaterialTheme.colorScheme.onPrimary,
                        strokeWidth = 2.dp,
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Saving...")
                } else {
                    Text(if (isEditing) "Save address" else "Save address")
                }
            }
        }
    }
}

@Composable
private fun AddressTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    error: String?,
    keyboardType: KeyboardType = KeyboardType.Text,
    singleLine: Boolean = true,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = Modifier.fillMaxWidth(),
        label = { Text(label) },
        singleLine = singleLine,
        isError = error != null,
        supportingText = if (error != null) {
            { Text(text = error) }
        } else {
            null
        },
        shape = RoundedCornerShape(16.dp),
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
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
