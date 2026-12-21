package com.localskincare.presentation.orders

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing

fun orderStatusLabel(status: String): String = when (status) {
    "pending", "pending_payment" -> "Pending payment"
    "confirmed" -> "Confirmed"
    "processing" -> "Processing"
    "ready_for_delivery" -> "Ready for delivery"
    "out_for_delivery" -> "Out for delivery"
    "shipped" -> "Shipped"
    "delivered" -> "Delivered"
    "cancelled" -> "Cancelled"
    "paid" -> "Paid"
    "submitted" -> "Awaiting review"
    "under_review" -> "Under review"
    "failed" -> "Failed"
    "rejected" -> "Rejected"
    else -> status
        .replace('_', ' ')
        .replaceFirstChar { it.uppercase() }
}

fun paymentMethodLabel(method: String?): String = when (method) {
    "bank_transfer" -> "Bank transfer"
    "online_gateway" -> "Online payment"
    else -> method?.replace('_', ' ').orEmpty().replaceFirstChar { it.uppercase() }.ifBlank { "Payment" }
}

@Composable
fun OrderStatusBadge(
    status: String,
    modifier: Modifier = Modifier,
) {
    val containerColor: Color
    val contentColor: Color
    when (status) {
        "pending", "pending_payment" -> {
            containerColor = MaterialTheme.colorScheme.tertiary.copy(alpha = 0.14f)
            contentColor = MaterialTheme.colorScheme.tertiary
        }
        "confirmed", "processing" -> {
            containerColor = MaterialTheme.colorScheme.primaryContainer
            contentColor = MaterialTheme.colorScheme.primary
        }
        "ready_for_delivery", "out_for_delivery", "shipped" -> {
            containerColor = Color(0xFFE3ECF7)
            contentColor = Color(0xFF2F5D8A)
        }
        "delivered", "paid" -> {
            containerColor = Color(0xFFE1F0E4)
            contentColor = Color(0xFF2E6B3E)
        }
        "cancelled" -> {
            containerColor = MaterialTheme.colorScheme.errorContainer
            contentColor = MaterialTheme.colorScheme.onErrorContainer
        }
        else -> {
            containerColor = MaterialTheme.colorScheme.surfaceVariant
            contentColor = MaterialTheme.colorScheme.onSurfaceVariant
        }
    }
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(50),
        color = containerColor,
    ) {
        Text(
            text = orderStatusLabel(status),
            modifier = Modifier.padding(
                horizontal = LocalSkincareSpacing.small + 2.dp,
                vertical = 5.dp,
            ),
            style = MaterialTheme.typography.labelSmall,
            color = contentColor,
        )
    }
}
