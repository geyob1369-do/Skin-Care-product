package com.localskincare.presentation.orders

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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.data.repository.SessionState
import com.localskincare.models.OrderSummary
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.formatting.formatDateTime
import com.localskincare.ui.formatting.formatEtb

@Composable
fun OrdersScreen(
    viewModel: OrdersViewModel,
    onSignIn: () -> Unit,
    onOpenOrder: (Int) -> Unit,
    onShopNow: () -> Unit,
) {
    val session by viewModel.session.collectAsState()
    val state by viewModel.state.collectAsState()
    val isSignedIn = session is SessionState.SignedIn

    LaunchedEffect(isSignedIn) {
        if (isSignedIn) viewModel.loadOrders()
    }

    ScreenFrame {
        ScreenHeader(
            eyebrow = "A LITTLE HISTORY",
            title = "Your orders",
            description = "Every order and delivery update, gathered here.",
        )
        when {
            !isSignedIn -> {
                EmptyStateCard(
                    icon = Icons.Filled.CheckCircle,
                    title = "Sign in to see your orders",
                    message = "Sign in or create an account to place orders and follow each delivery update.",
                    actionLabel = "Go to profile",
                    onAction = onSignIn,
                )
            }
            state.isLoading && state.orders.isEmpty() -> {
                LoadingStateCard("Loading your orders...")
            }
            state.error != null && state.orders.isEmpty() -> {
                ErrorStateCard(
                    message = state.error.orEmpty(),
                    onRetry = viewModel::loadOrders,
                )
            }
            state.orders.isEmpty() -> {
                EmptyStateCard(
                    icon = Icons.Filled.CheckCircle,
                    title = "No orders just yet",
                    message = "When you place an order, its status and delivery details will show here.",
                    actionLabel = "Start shopping",
                    onAction = onShopNow,
                )
            }
            else -> {
                Column(verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium)) {
                    state.orders.forEach { order ->
                        OrderCard(
                            order = order,
                            onClick = { onOpenOrder(order.id) },
                        )
                    }
                    if (state.error != null) {
                        Text(
                            text = state.error.orEmpty(),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                        )
                        TextButton(
                            onClick = {
                                if (state.page < state.totalPages) {
                                    viewModel.loadMore()
                                } else {
                                    viewModel.loadOrders()
                                }
                            },
                        ) {
                            Text("Try again", color = MaterialTheme.colorScheme.primary)
                        }
                    }
                    if (state.page < state.totalPages) {
                        OutlinedButton(
                            onClick = viewModel::loadMore,
                            enabled = !state.isLoadingMore,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                            colors = ButtonDefaults.outlinedButtonColors(
                                contentColor = MaterialTheme.colorScheme.primary,
                            ),
                        ) {
                            if (state.isLoadingMore) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    color = MaterialTheme.colorScheme.primary,
                                    strokeWidth = 2.dp,
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Loading orders...")
                            } else {
                                Text("Load more orders")
                            }
                        }
                    }
                    Text(
                        text = "Showing ${state.orders.size} of ${state.total} " +
                            if (state.total == 1) "order" else "orders",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun OrderCard(
    order: OrderSummary,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Column(
            modifier = Modifier.padding(LocalSkincareSpacing.medium),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = order.orderReference,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                OrderStatusBadge(order.status)
            }
            order.payment?.let { payment ->
                Text(
                    text = if (payment.simulated || payment.provider == "simulated") {
                        "Simulated payment (demo) · ${orderStatusLabel(payment.status)}"
                    } else {
                        "${paymentMethodLabel(payment.paymentMethod)} · ${orderStatusLabel(payment.status)}"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = formatDateTime(order.createdAt),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        text = formatEtb(order.total),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
        }
    }
}
