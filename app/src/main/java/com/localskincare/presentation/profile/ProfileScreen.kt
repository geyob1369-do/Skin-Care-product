package com.localskincare.presentation.profile

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MailOutline
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults as M3ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.data.repository.SessionState
import com.localskincare.models.CustomerProfile
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.formatting.formatDate
import kotlinx.coroutines.launch

@Composable
fun ProfileScreen(
    sessionViewModel: SessionViewModel,
    onOpenOrders: () -> Unit,
    onOpenAddresses: () -> Unit,
) {
    val session by sessionViewModel.session.collectAsState()
    val form by sessionViewModel.form.collectAsState()
    val profileEdit by sessionViewModel.profileEdit.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }
    val coroutineScope = rememberCoroutineScope()
    var showLogoutDialog by rememberSaveable { mutableStateOf(false) }
    var showEditDialog by rememberSaveable { mutableStateOf(false) }

    val showMessage: (String) -> Unit = { message ->
        coroutineScope.launch { snackbarHostState.showSnackbar(message) }
    }

    LaunchedEffect(profileEdit.saved) {
        if (profileEdit.saved) {
            showEditDialog = false
            sessionViewModel.consumeProfileSaved()
            snackbarHostState.showSnackbar("Profile updated.")
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        when (val current = session) {
            SessionState.Restoring -> {
                ScreenFrame {
                    ScreenHeader(
                        eyebrow = "YOUR ACCOUNT",
                        title = "Your profile",
                        description = "Checking your session...",
                    )
                    LoadingStateCard("Loading your account...")
                }
            }
            is SessionState.SignedOut -> {
                AuthScreen(
                    form = form,
                    notice = current.notice,
                    onModeChange = sessionViewModel::setMode,
                    onFullNameChange = sessionViewModel::onFullNameChange,
                    onEmailChange = sessionViewModel::onEmailChange,
                    onPhoneChange = sessionViewModel::onPhoneChange,
                    onPasswordChange = sessionViewModel::onPasswordChange,
                    onConfirmPasswordChange = sessionViewModel::onConfirmPasswordChange,
                    onSubmit = sessionViewModel::submit,
                )
            }
            is SessionState.SignedIn -> {
                ProfileContent(
                    profile = current.customer,
                    onOpenOrders = onOpenOrders,
                    onOpenAddresses = onOpenAddresses,
                    onEditProfile = {
                        sessionViewModel.resetProfileEdit()
                        showEditDialog = true
                    },
                    onComingSoon = { feature ->
                        showMessage("$feature will be available soon.")
                    },
                    onAbout = {
                        showMessage("Luma Skin Care · Ethiopia · Version 1.0")
                    },
                    onLogout = { showLogoutDialog = true },
                )
            }
        }
        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = LocalSkincareSpacing.medium, vertical = 8.dp),
        )
    }

    if (showEditDialog) {
        val signedInProfile = (session as? SessionState.SignedIn)?.customer
        if (signedInProfile != null) {
            EditProfileDialog(
                profile = signedInProfile,
                state = profileEdit,
                onFieldChanged = sessionViewModel::onProfileFieldErrorCleared,
                onSave = sessionViewModel::saveProfile,
                onDismiss = { showEditDialog = false },
            )
        }
    }

    if (showLogoutDialog) {
        AlertDialog(
            onDismissRequest = { showLogoutDialog = false },
            containerColor = MaterialTheme.colorScheme.surface,
            title = {
                Text(
                    text = "Log out?",
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            },
            text = {
                Text(
                    text = "You can sign in again at any time. Your bag stays saved to your account.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showLogoutDialog = false
                        sessionViewModel.logout()
                    },
                ) {
                    Text("Log out", color = MaterialTheme.colorScheme.primary)
                }
            },
            dismissButton = {
                TextButton(onClick = { showLogoutDialog = false }) {
                    Text(
                        text = "Stay signed in",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
    }
}

@Composable
private fun ProfileContent(
    profile: CustomerProfile,
    onOpenOrders: () -> Unit,
    onOpenAddresses: () -> Unit,
    onEditProfile: () -> Unit,
    onComingSoon: (String) -> Unit,
    onAbout: () -> Unit,
    onLogout: () -> Unit,
) {
    ScreenFrame {
        ScreenHeader(
            eyebrow = "YOUR ACCOUNT",
            title = "Your profile",
            description = "Your details, your orders and the help you need.",
        )
        ProfileHeaderCard(
            profile = profile,
            onEditProfile = onEditProfile,
        )
        SectionLabel(text = "ACCOUNT")
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(24.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Column {
                AccountOptionRow(
                    icon = Icons.AutoMirrored.Filled.List,
                    title = "My Orders",
                    subtitle = "Track and revisit your purchases",
                    onClick = onOpenOrders,
                )
                RowDivider()
                AccountOptionRow(
                    icon = Icons.Filled.LocationOn,
                    title = "Delivery Addresses",
                    subtitle = "Save addresses for faster checkout",
                    onClick = onOpenAddresses,
                )
                RowDivider()
                AccountOptionRow(
                    icon = Icons.Filled.Lock,
                    title = "Payments & Receipts",
                    subtitle = "Pay or upload a receipt from any pending order",
                    onClick = onOpenOrders,
                )
                RowDivider()
                AccountOptionRow(
                    icon = Icons.Filled.Phone,
                    title = "Help & Support",
                    subtitle = "We reply within one working day",
                    onClick = { onComingSoon("Live support") },
                )
                RowDivider()
                AccountOptionRow(
                    icon = Icons.Filled.Info,
                    title = "About Us",
                    subtitle = "Made in Ethiopia, for Ethiopian skin",
                    onClick = onAbout,
                )
                RowDivider()
                AccountOptionRow(
                    icon = Icons.AutoMirrored.Filled.ExitToApp,
                    title = "Logout",
                    subtitle = null,
                    onClick = onLogout,
                    tint = MaterialTheme.colorScheme.tertiary,
                    showChevron = false,
                )
            }
        }
        Text(
            text = "Your account and bag are synced with Luma Skin Care.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ProfileHeaderCard(
    profile: CustomerProfile,
    onEditProfile: () -> Unit,
) {
    val memberLine = profile.createdAt
        ?.takeIf { it.isNotBlank() }
        ?.let { "Member since ${formatDate(it, "MMMM yyyy")}" }
        ?: "Luma Skin Care member"

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Column(
            modifier = Modifier.padding(LocalSkincareSpacing.medium),
            verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
            ) {
                Box(
                    modifier = Modifier
                        .size(68.dp)
                        .background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = profile.initials,
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Text(
                        text = profile.fullName,
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = memberLine,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                    )
                }
            }
            RowDivider()
            ContactRow(
                icon = Icons.Filled.MailOutline,
                text = profile.email,
            )
            ContactRow(
                icon = Icons.Filled.Phone,
                text = profile.phone?.takeIf { it.isNotBlank() } ?: "No phone number saved",
            )
            OutlinedButton(
                onClick = onEditProfile,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = MaterialTheme.colorScheme.primary,
                ),
            ) {
                Icon(
                    imageVector = Icons.Filled.Edit,
                    contentDescription = null,
                    modifier = Modifier.size(16.dp),
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text("Edit profile", style = MaterialTheme.typography.titleMedium)
            }
        }
    }
}

@Composable
private fun ContactRow(
    icon: ImageVector,
    text: String,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(16.dp),
        )
        Text(
            text = text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun AccountOptionRow(
    icon: ImageVector,
    title: String,
    subtitle: String?,
    onClick: () -> Unit,
    tint: Color = MaterialTheme.colorScheme.primary,
    showChevron: Boolean = true,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = LocalSkincareSpacing.medium, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = tint,
                modifier = Modifier.size(19.dp),
            )
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                color = if (showChevron) MaterialTheme.colorScheme.onSurface else tint,
            )
            if (subtitle != null) {
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (showChevron) {
            Icon(
                imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

@Composable
private fun EditProfileDialog(
    profile: CustomerProfile,
    state: ProfileEditState,
    onFieldChanged: (ProfileField) -> Unit,
    onSave: (String, String) -> Unit,
    onDismiss: () -> Unit,
) {
    var fullName by remember(profile.id) { mutableStateOf(profile.fullName) }
    var phone by remember(profile.id) { mutableStateOf(profile.phone.orEmpty()) }

    AlertDialog(
        onDismissRequest = { if (!state.isSaving) onDismiss() },
        containerColor = MaterialTheme.colorScheme.surface,
        title = {
            Text(
                text = "Edit profile",
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onSurface,
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    text = "Your email address stays the same.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedTextField(
                    value = fullName,
                    onValueChange = {
                        fullName = it
                        onFieldChanged(ProfileField.FullName)
                    },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Full name") },
                    singleLine = true,
                    isError = state.fieldErrors[ProfileField.FullName] != null,
                    supportingText = state.fieldErrors[ProfileField.FullName]?.let { error ->
                        { Text(error) }
                    },
                    shape = RoundedCornerShape(14.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                        focusedBorderColor = MaterialTheme.colorScheme.primary,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outline,
                    ),
                )
                OutlinedTextField(
                    value = phone,
                    onValueChange = {
                        phone = it
                        onFieldChanged(ProfileField.Phone)
                    },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Phone number") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    isError = state.fieldErrors[ProfileField.Phone] != null,
                    supportingText = state.fieldErrors[ProfileField.Phone]?.let { error ->
                        { Text(error) }
                    },
                    shape = RoundedCornerShape(14.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                        focusedBorderColor = MaterialTheme.colorScheme.primary,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outline,
                    ),
                )
                if (state.error != null) {
                    Text(
                        text = state.error,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(fullName, phone) },
                enabled = !state.isSaving,
                shape = RoundedCornerShape(14.dp),
                colors = M3ButtonDefaults.buttonColors(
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
                    Text("Save changes")
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !state.isSaving) {
                Text(
                    text = "Cancel",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
    )
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.tertiary,
    )
}

@Composable
private fun RowDivider() {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(MaterialTheme.colorScheme.outline),
    )
}
