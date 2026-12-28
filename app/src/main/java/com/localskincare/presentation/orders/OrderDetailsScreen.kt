package com.localskincare.presentation.orders

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.data.repository.SessionState
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.components.SnackbarMessages
import com.localskincare.ui.formatting.formatDateTime
import com.localskincare.ui.formatting.formatEtb

@Composable
fun OrderDetailsScreen(
    orderId: Int,
    viewModel: OrderDetailsViewModel,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onPayOrder: () -> Unit,
) {
    val session by viewModel.session.collectAsState()
    val state by viewModel.state.collectAsState()
    val isSignedIn = session is SessionState.SignedIn
    val snackbarHostState = remember { SnackbarHostState() }
    var showCancelDialog by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(orderId, isSignedIn) {
        if (isSignedIn) viewModel.loadOrder(orderId)
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        if (isSignedIn) viewModel.loadOrder(orderId)
    }
    SnackbarMessages(messages = viewModel.messages, snackbarHostState = snackbarHostState)

    Box(modifier = Modifier.fillMaxSize()) {
        when {
            !isSignedIn -> {
                ScreenFrame {
                    BackButton(onBack)
                    ScreenHeader(
                        eyebrow = "ORDER DETAILS",
                        title = "Order details",
                        description = "Sign in to see this order.",
                    )
                    EmptyStateCard(
                        icon = Icons.Filled.CheckCircle,
                        title = "Sign in to see this order",
                        message = "Sign in or create an account to view your order details.",
                        actionLabel = "Go to profile",
                        onAction = onSignIn,
                    )
                }
            }
            state.isLoading && state.order == null -> {
                ScreenFrame {
                    BackButton(onBack)
                    LoadingStateCard("Loading order...")
                }
            }
            state.error != null && state.order == null -> {
                ScreenFrame {
                    BackButton(onBack)
                    ScreenHeader(
                        eyebrow = "ORDER DETAILS",
                        title = "Order details",
                        description = "We could not load this order.",
                    )
                    ErrorStateCard(
                        message = state.error.orEmpty(),
                        onRetry = { viewModel.loadOrder(orderId) },
                    )
                }
            }
            state.notFound -> {
                ScreenFrame {
                    BackButton(onBack)
                    ScreenHeader(
                        eyebrow = "ORDER DETAILS",
                        title = "Order details",
                        description = "This order is not available.",
                    )
                    EmptyStateCard(
                        icon = Icons.Filled.CheckCircle,
                        title = "Order not found",
                        message = "This order does not exist or belongs to another account.",
                        actionLabel = "Go back",
                        onAction = onBack,
                    )
                }
            }
            state.order != null -> {
                val order = state.order ?: return@Box
                val latestPayment = order.payment ?: order.payments.firstOrNull()
                val canCancel = order.canCancel ||
                    (
                        (order.status == "pending" || order.status == "pending_payment") &&
                            (
                                latestPayment == null ||
                                    latestPayment.status !in setOf(
                                        "pending",
                                        "submitted",
                                        "under_review",
                                        "paid",
                                    )
                                )
                        )
                val needsReceipt = latestPayment?.needsReceipt == true
                val underReview = latestPayment?.isUnderReview == true
                val chapaPending = latestPayment?.isChapaPending == true
                ScreenFrame {
                    BackButton(onBack)
                    ScreenHeader(
                        eyebrow = "ORDER ${order.orderReference}",
                        title = "Order details",
                        description = "Placed ${formatDateTime(order.createdAt)}",
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        OrderStatusBadge(status = order.status)
                        if (canCancel) {
                            TextButton(
                                onClick = { showCancelDialog = true },
                                enabled = !state.isCancelling,
                            ) {
                                Text(
                                    text = if (state.isCancelling) "Cancelling..." else "Cancel order",
                                    color = MaterialTheme.colorScheme.error,
                                )
                            }
                        }
                    }
                    if (order.canPay) {
                        Button(
                            onClick = onPayOrder,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(16.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = MaterialTheme.colorScheme.primary,
                            ),
                        ) {
                            Text(
                                text = if (latestPayment?.status == "rejected" || latestPayment?.status == "failed") {
                                    "Try payment again"
                                } else {
                                    "Pay for this order"
                                },
                                style = MaterialTheme.typography.titleMedium,
                            )
                        }
                        Text(
                            text = "Pay with Chapa (test mode), simulated online payment (academic demo) or manual bank transfer with receipt upload.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else if (needsReceipt || underReview || chapaPending) {
                        OutlinedButton(
                            onClick = onPayOrder,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(16.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                            colors = ButtonDefaults.outlinedButtonColors(
                                contentColor = MaterialTheme.colorScheme.primary,
                            ),
                        ) {
                            Text(
                                text = when {
                                    needsReceipt -> "Upload transfer receipt"
                                    chapaPending -> "Continue Chapa payment"
                                    else -> "View payment status"
                                },
                            )
                        }
                    }
                    if (order.cancelledAt != null) {
                        Text(
                            text = "Cancelled on ${formatDateTime(order.cancelledAt)}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }

                    if (latestPayment != null) {
                        SectionCard(title = "PAYMENT") {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = if (latestPayment.simulated || latestPayment.provider == "simulated") {
                                        "SIMULATED PAYMENT (DEMO)"
                                    } else {
                                        paymentMethodLabel(latestPayment.paymentMethod)
                                    },
                                    style = MaterialTheme.typography.titleSmall,
                                    color = MaterialTheme.colorScheme.onSurface,
                                )
                                OrderStatusBadge(status = latestPayment.status)
                            }
                            DetailLine(label = "Amount", value = formatEtb(latestPayment.amount))
                            latestPayment.bankName?.takeIf { it.isNotBlank() }?.let {
                                DetailLine(label = "Bank", value = it)
                            }
                            latestPayment.transactionReference?.takeIf { it.isNotBlank() }?.let {
                                DetailLine(label = "Reference", value = it)
                            }
                            if (latestPayment.isBankTransfer) {
                                DetailLine(
                                    label = "Receipt",
                                    value = if (latestPayment.hasReceipt) "Uploaded" else "Not uploaded yet",
                                )
                            }
                            latestPayment.rejectionReason?.takeIf { it.isNotBlank() }?.let { reason ->
                                Surface(
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(12.dp),
                                    color = MaterialTheme.colorScheme.errorContainer,
                                ) {
                                    Text(
                                        text = "Rejection reason: $reason",
                                        modifier = Modifier.padding(10.dp),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onErrorContainer,
                                    )
                                }
                            }
                        }
                    }

                    SectionCard(title = "ITEMS") {
                        order.items.forEachIndexed { index, item ->
                            if (index > 0) CardDivider()
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.Top,
                            ) {
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    Text(
                                        text = item.productName,
                                        style = MaterialTheme.typography.titleSmall,
                                        color = MaterialTheme.colorScheme.onSurface,
                                    )
                                    Text(
                                        text = "${item.quantity} × ${formatEtb(item.unitPrice)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Spacer(modifier = Modifier.width(12.dp))
                                Text(
                                    text = formatEtb(item.lineSubtotal),
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onSurface,
                                )
                            }
                        }
                    }

                    SectionCard(title = "DELIVERY DETAILS") {
                        DetailLine(label = "Recipient", value = order.delivery.recipientName)
                        DetailLine(label = "Phone", value = order.delivery.phone)
                        DetailLine(label = "Address", value = order.delivery.address)
                        val area = listOfNotNull(order.delivery.subcity, order.delivery.woreda)
                            .filter { it.isNotBlank() }
                            .joinToString(", ")
                        if (area.isNotBlank()) {
                            DetailLine(label = "Subcity / Woreda", value = area)
                        }
                        val place = listOfNotNull(order.delivery.city, order.delivery.region)
                            .filter { it.isNotBlank() }
                            .joinToString(", ")
                        if (place.isNotBlank()) {
                            DetailLine(label = "City / Region", value = place)
                        }
                        order.delivery.instructions
                            ?.takeIf { it.isNotBlank() }
                            ?.let { DetailLine(label = "Instructions", value = it) }
                    }

                    SectionCard(title = "ORDER SUMMARY") {
                        SummaryRow(label = "Subtotal", value = formatEtb(order.subtotal))
                        SummaryRow(label = "Delivery fee", value = formatEtb(order.deliveryFee))
                        CardDivider()
                        SummaryRow(
                            label = "Total",
                            value = formatEtb(order.total),
                            emphasize = true,
                        )
                    }

                    if (order.statusHistory.isNotEmpty()) {
                        SectionCard(title = "ORDER TIMELINE") {
                            order.statusHistory.forEachIndexed { index, event ->
                                if (index > 0) CardDivider()
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = orderStatusLabel(event.toStatus),
                                            style = MaterialTheme.typography.titleSmall,
                                            color = MaterialTheme.colorScheme.onSurface,
                                        )
                                        event.createdAt?.takeIf { it.isNotBlank() }?.let { ts ->
                                            Text(
                                                text = formatDateTime(ts),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                    event.reason?.takeIf { it.isNotBlank() }?.let { reason ->
                                        Text(
                                            text = reason,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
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

    if (showCancelDialog) {
        AlertDialog(
            onDismissRequest = { showCancelDialog = false },
            containerColor = MaterialTheme.colorScheme.surface,
            title = {
                Text(
                    text = "Cancel this order?",
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            },
            text = {
                Text(
                    text = "This releases your reserved items. This action cannot be undone.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showCancelDialog = false
                        viewModel.cancelOrder(orderId)
                    },
                ) {
                    Text("Cancel order", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { showCancelDialog = false }) {
                    Text(
                        text = "Keep order",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
    }
}

@Composable
private fun BackButton(onBack: () -> Unit) {
    IconButton(onClick = onBack) {
        Icon(
            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
            contentDescription = "Go back",
            tint = MaterialTheme.colorScheme.primary,
        )
    }
}

@Composable
private fun SectionCard(
    title: String,
    content: @Composable ColumnScope.() -> Unit,
) {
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
                text = title,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.tertiary,
            )
            content()
        }
    }
}

@Composable
private fun CardDivider() {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(MaterialTheme.colorScheme.outline),
    )
}

@Composable
private fun DetailLine(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top,
    ) {
        Text(
            text = label,
            modifier = Modifier.width(120.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            text = value,
            modifier = Modifier.weight(1f),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
    }
}

@Composable
private fun SummaryRow(label: String, value: String, emphasize: Boolean = false) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            style = if (emphasize) {
                MaterialTheme.typography.titleMedium
            } else {
                MaterialTheme.typography.bodyMedium
            },
            color = if (emphasize) {
                MaterialTheme.colorScheme.onSurface
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
        )
        Text(
            text = value,
            style = if (emphasize) {
                MaterialTheme.typography.titleMedium
            } else {
                MaterialTheme.typography.bodyMedium
            },
            fontWeight = if (emphasize) FontWeight.Bold else FontWeight.Normal,
            color = if (emphasize) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.onSurface
            },
        )
    }
}
