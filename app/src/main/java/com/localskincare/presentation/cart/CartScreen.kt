package com.localskincare.presentation.cart

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.models.CartItem
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.components.SkincareRemoteImage
import com.localskincare.ui.components.SnackbarMessages
import com.localskincare.ui.formatting.formatEtb

@Composable
fun CartScreen(
    viewModel: CartViewModel,
    onBrowseCategories: () -> Unit,
    onSignIn: () -> Unit,
    onCheckout: () -> Unit,
) {
    val state by viewModel.state.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(Unit) { viewModel.refresh() }
    SnackbarMessages(messages = viewModel.messages, snackbarHostState = snackbarHostState)

    Box(modifier = Modifier.fillMaxSize()) {
        ScreenFrame {
            ScreenHeader(
                eyebrow = "YOUR SELECTION",
                title = "Shopping bag",
                description = "The good things you choose, all in one place.",
            )
            when {
                !state.isSignedIn -> {
                    EmptyStateCard(
                        icon = Icons.Filled.ShoppingCart,
                        title = "Sign in to use your bag",
                        message = "Sign in or create an account to save your bag and keep it in sync.",
                        actionLabel = "Go to profile",
                        onAction = onSignIn,
                    )
                }
                state.isLoading && state.cart.items.isEmpty() -> {
                    LoadingStateCard("Loading your bag...")
                }
                state.error != null && state.cart.items.isEmpty() -> {
                    ErrorStateCard(
                        message = state.error.orEmpty(),
                        onRetry = viewModel::refresh,
                    )
                }
                state.cart.items.isEmpty() -> {
                    EmptyStateCard(
                        icon = Icons.Filled.ShoppingCart,
                        title = "Your bag is taking a quiet moment",
                        message = "When you find something you love, it will be waiting here.",
                        actionLabel = "Explore categories",
                        onAction = onBrowseCategories,
                    )
                }
                else -> {
                    Column(verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium)) {
                        state.cart.items.forEach { item ->
                            CartLineItem(
                                item = item,
                                updating = state.isUpdating,
                                onQuantityChange = { quantity -> viewModel.setQuantity(item, quantity) },
                                onRemove = { viewModel.removeItem(item) },
                            )
                        }
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(20.dp),
                            color = MaterialTheme.colorScheme.surface,
                        ) {
                            Row(
                                modifier = Modifier.padding(LocalSkincareSpacing.medium),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text("Subtotal", style = MaterialTheme.typography.titleMedium)
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    if (state.isUpdating) {
                                        CircularProgressIndicator(
                                            modifier = Modifier.size(16.dp),
                                            color = MaterialTheme.colorScheme.primary,
                                            strokeWidth = 2.dp,
                                        )
                                    }
                                    Text(
                                        text = formatEtb(state.cart.subtotal),
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.primary,
                                    )
                                }
                            }
                        }
                        Button(
                            onClick = onCheckout,
                            enabled = !state.isUpdating && state.cart.items.isNotEmpty(),
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(16.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = MaterialTheme.colorScheme.primary,
                            ),
                        ) {
                            Text("Proceed to checkout")
                        }
                        Text(
                            text = "Delivery details are entered at checkout. The delivery fee is added when you place the order.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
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
}

@Composable
private fun CartLineItem(
    item: CartItem,
    updating: Boolean,
    onQuantityChange: (Int) -> Unit,
    onRemove: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Row(
            modifier = Modifier.padding(10.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SkincareRemoteImage(
                imageUrl = item.imageUrl,
                contentDescription = item.productName,
                modifier = Modifier
                    .height(104.dp)
                    .aspectRatio(0.82f),
                placeholderColor = MaterialTheme.colorScheme.primaryContainer,
                shape = RoundedCornerShape(16.dp),
                showLoadingIndicator = false,
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Text(
                    text = "LUMA SKINCARE",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.tertiary,
                )
                Text(
                    text = item.productName,
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = formatEtb(item.unitPrice),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary,
                )
                if (!item.isAvailable) {
                    Text(
                        text = "Currently unavailable",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.tertiary,
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        QuantityButton(
                            text = "−",
                            description = if (item.quantity <= 1) {
                                "Remove ${item.productName}"
                            } else {
                                "Remove one ${item.productName}"
                            },
                            enabled = !updating && item.isAvailable,
                            onClick = { onQuantityChange(item.quantity - 1) },
                        )
                        Text(
                            text = item.quantity.toString(),
                            modifier = Modifier.padding(horizontal = 11.dp),
                            style = MaterialTheme.typography.titleSmall,
                        )
                        QuantityButton(
                            imageVector = Icons.Filled.Add,
                            text = "+",
                            description = "Add one ${item.productName}",
                            enabled = !updating &&
                                item.isAvailable &&
                                item.quantity < item.stockQuantity,
                            onClick = { onQuantityChange(item.quantity + 1) },
                        )
                    }
                    Box(modifier = Modifier.weight(1f))
                    TextButton(
                        onClick = onRemove,
                        enabled = !updating,
                    ) {
                        Text(
                            text = "Remove",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.tertiary,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun QuantityButton(
    imageVector: androidx.compose.ui.graphics.vector.ImageVector? = null,
    text: String,
    description: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer) {
        IconButton(
            onClick = onClick,
            enabled = enabled,
            modifier = Modifier
                .size(32.dp)
                .semantics { contentDescription = description },
        ) {
            if (imageVector != null) {
                Icon(
                    imageVector = imageVector,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp),
                )
            } else {
                Text(text = text, color = MaterialTheme.colorScheme.primary)
            }
        }
    }
}
