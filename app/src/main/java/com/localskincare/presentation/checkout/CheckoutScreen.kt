package com.localskincare.presentation.checkout

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.data.repository.SessionState
import com.localskincare.models.SavedAddress
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.formatting.formatEtb

@Composable
fun CheckoutScreen(
    viewModel: CheckoutViewModel,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onOrderPlaced: (Int) -> Unit,
) {
    val session by viewModel.session.collectAsState()
    val cartState by viewModel.cartState.collectAsState()
    val state by viewModel.state.collectAsState()
    val customer = (session as? SessionState.SignedIn)?.customer

    LaunchedEffect(customer?.id) {
        if (customer != null) {
            viewModel.prefillFrom(customer)
            viewModel.loadAddresses()
        }
    }
    LaunchedEffect(Unit) { viewModel.refreshCart() }
    LaunchedEffect(state.placedOrderId) {
        state.placedOrderId?.let { orderId -> onOrderPlaced(orderId) }
    }

    ScreenFrame {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = "Back to bag",
                    tint = MaterialTheme.colorScheme.primary,
                )
            }
            Text(
                text = "Checkout",
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onBackground,
            )
        }
        ScreenHeader(
            eyebrow = "ONE LAST STEP",
            title = "Delivery details",
            description = "Tell us where to bring your order.",
        )

        when {
            session !is SessionState.SignedIn -> {
                EmptyStateCard(
                    icon = Icons.Filled.ShoppingCart,
                    title = "Sign in to check out",
                    message = "Sign in or create an account to place your order.",
                    actionLabel = "Go to profile",
                    onAction = onSignIn,
                )
            }
            cartState.isLoading && cartState.cart.items.isEmpty() -> {
                LoadingStateCard("Loading your bag...")
            }
            cartState.cart.items.isEmpty() -> {
                EmptyStateCard(
                    icon = Icons.Filled.ShoppingCart,
                    title = "Your bag is empty",
                    message = "Add a product to your bag before checkout.",
                    actionLabel = "Go back",
                    onAction = onBack,
                )
            }
            else -> {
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
                            text = "ORDER SUMMARY",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.tertiary,
                        )
                        cartState.cart.items.forEach { item ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.Top,
                            ) {
                                Text(
                                    text = "${item.quantity} × ${item.productName}",
                                    modifier = Modifier.weight(1f),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurface,
                                )
                                Spacer(modifier = Modifier.width(12.dp))
                                Text(
                                    text = formatEtb(item.subtotal),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurface,
                                )
                            }
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(1.dp)
                                .background(MaterialTheme.colorScheme.outline),
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Subtotal", style = MaterialTheme.typography.titleMedium)
                            Text(
                                text = formatEtb(cartState.cart.subtotal),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                        Text(
                            text = "The delivery fee is added by the server when you place the order.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                if (state.savedAddresses.isNotEmpty() || state.isLoadingAddresses) {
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
                                text = "SAVED ADDRESSES",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.tertiary,
                            )
                            if (state.isLoadingAddresses && state.savedAddresses.isEmpty()) {
                                Text(
                                    text = "Loading saved addresses...",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            state.savedAddresses.forEach { address ->
                                SavedAddressOption(
                                    address = address,
                                    selected = state.selectedAddressId == address.id,
                                    onClick = { viewModel.selectAddress(address) },
                                )
                            }
                            Text(
                                text = "Tap an address to fill the form below. You can still edit it for this order.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }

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
                            text = "DELIVERY DETAILS",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.tertiary,
                        )
                        DeliveryTextField(
                            value = state.form.recipientName,
                            onValueChange = {
                                viewModel.onFieldChange(DeliveryField.RecipientName, it)
                            },
                            label = "Recipient full name",
                            error = state.fieldErrors[DeliveryField.RecipientName],
                        )
                        DeliveryTextField(
                            value = state.form.phone,
                            onValueChange = { viewModel.onFieldChange(DeliveryField.Phone, it) },
                            label = "Phone number",
                            error = state.fieldErrors[DeliveryField.Phone],
                            keyboardType = KeyboardType.Phone,
                        )
                        DeliveryTextField(
                            value = state.form.region,
                            onValueChange = { viewModel.onFieldChange(DeliveryField.Region, it) },
                            label = "Region",
                            error = state.fieldErrors[DeliveryField.Region],
                        )
                        DeliveryTextField(
                            value = state.form.city,
                            onValueChange = { viewModel.onFieldChange(DeliveryField.City, it) },
                            label = "City",
                            error = state.fieldErrors[DeliveryField.City],
                        )
                        DeliveryTextField(
                            value = state.form.subcity,
                            onValueChange = { viewModel.onFieldChange(DeliveryField.Subcity, it) },
                            label = "Subcity",
                            error = state.fieldErrors[DeliveryField.Subcity],
                        )
                        DeliveryTextField(
                            value = state.form.woreda,
                            onValueChange = { viewModel.onFieldChange(DeliveryField.Woreda, it) },
                            label = "Woreda",
                            error = state.fieldErrors[DeliveryField.Woreda],
                        )
                        DeliveryTextField(
                            value = state.form.address,
                            onValueChange = { viewModel.onFieldChange(DeliveryField.Address, it) },
                            label = "Delivery address",
                            error = state.fieldErrors[DeliveryField.Address],
                            singleLine = false,
                        )
                        DeliveryTextField(
                            value = state.form.instructions,
                            onValueChange = {
                                viewModel.onFieldChange(DeliveryField.Instructions, it)
                            },
                            label = "Delivery instructions (optional)",
                            error = state.fieldErrors[DeliveryField.Instructions],
                            singleLine = false,
                        )
                    }
                }

                if (state.submitError != null) {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(16.dp),
                        color = MaterialTheme.colorScheme.errorContainer,
                    ) {
                        Text(
                            text = state.submitError.orEmpty(),
                            modifier = Modifier.padding(LocalSkincareSpacing.medium),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                        )
                    }
                }

                Button(
                    onClick = viewModel::submit,
                    enabled = !state.isSubmitting,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                    ),
                ) {
                    if (state.isSubmitting) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            color = MaterialTheme.colorScheme.onPrimary,
                            strokeWidth = 2.dp,
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Placing order...")
                    } else {
                        Text("Place order")
                    }
                }
                Text(
                    text = "If anything goes wrong, your bag and details stay as they are.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun SavedAddressOption(
    address: SavedAddress,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(16.dp),
        color = if (selected) {
            MaterialTheme.colorScheme.primaryContainer
        } else {
            MaterialTheme.colorScheme.surface
        },
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.outline
            },
        ),
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Icon(
                imageVector = Icons.Filled.CheckCircle,
                contentDescription = null,
                tint = if (selected) {
                    MaterialTheme.colorScheme.primary
                } else {
                    MaterialTheme.colorScheme.outline
                },
                modifier = Modifier.size(18.dp),
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = if (address.isDefault) {
                        "${address.displayLabel} · Default"
                    } else {
                        address.displayLabel
                    },
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = "${address.recipientName} · ${address.phone}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = "${address.address}, ${address.subcity}, ${address.woreda}, ${address.city}, ${address.region}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun DeliveryTextField(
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
