package com.localskincare.presentation.orders

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.runtime.Composable
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader

@Composable
fun OrdersScreen() {
    ScreenFrame {
        ScreenHeader(
            eyebrow = "A LITTLE HISTORY",
            title = "Your orders",
            description = "Every order and delivery update, gathered here.",
        )
        EmptyStateCard(
            icon = Icons.Filled.CheckCircle,
            title = "No orders just yet",
            message = "When you place an order, its status and delivery details will show here.",
        )
    }
}
