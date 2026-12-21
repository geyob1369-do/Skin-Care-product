package com.localskincare.models

/** Latest payment for an order, if one exists. */
data class PaymentInfo(
    val id: Int,
    val paymentMethod: String,
    val status: String,
    val amount: Double,
    val currency: String,
    val transactionReference: String?,
    val gatewayTransactionId: String?,
    val provider: String?,
    val simulated: Boolean,
    val bankName: String?,
    val hasReceipt: Boolean,
    val receiptUploadedAt: String?,
    val statusMessage: String?,
    val rejectionReason: String?,
    val createdAt: String?,
    val verifiedAt: String?,
) {
    val isBankTransfer: Boolean
        get() = paymentMethod == "bank_transfer"

    /** A bank transfer that was submitted and is waiting for the store. */
    val isUnderReview: Boolean
        get() = isBankTransfer && status in setOf("submitted", "under_review")

    /** A bank transfer created but without a receipt yet. */
    val needsReceipt: Boolean
        get() = isBankTransfer && !hasReceipt && status in setOf("pending", "submitted")
}

/** One status change in the order timeline. */
data class OrderStatusEvent(
    val id: Int,
    val fromStatus: String?,
    val toStatus: String,
    val reason: String?,
    val createdAt: String?,
)

/** Order summary from `GET /api/orders`. */
data class OrderSummary(
    val id: Int,
    val orderReference: String,
    val status: String,
    val currency: String,
    val subtotal: Double,
    val deliveryFee: Double,
    val total: Double,
    val createdAt: String,
    val payment: PaymentInfo? = null,
)

data class OrderItem(
    val id: Int,
    val productId: Int?,
    val productName: String,
    val unitPrice: Double,
    val quantity: Int,
    val lineSubtotal: Double,
)

data class DeliveryDetails(
    val recipientName: String,
    val phone: String,
    val region: String?,
    val city: String?,
    val subcity: String?,
    val woreda: String?,
    val address: String,
    val instructions: String?,
)

/** Full order from `GET /api/orders/:id` and checkout. */
data class OrderDetail(
    val id: Int,
    val orderReference: String,
    val status: String,
    val currency: String,
    val subtotal: Double,
    val deliveryFee: Double,
    val total: Double,
    val createdAt: String,
    val updatedAt: String?,
    val cancelledAt: String?,
    val delivery: DeliveryDetails,
    val items: List<OrderItem>,
    val payment: PaymentInfo? = null,
    val payments: List<PaymentInfo> = emptyList(),
    val statusHistory: List<OrderStatusEvent> = emptyList(),
    val canPay: Boolean = false,
    val canCancel: Boolean = false,
)

/** Delivery form values sent to `POST /api/orders/checkout`. */
data class DeliveryInput(
    val recipientName: String,
    val phone: String,
    val region: String,
    val city: String,
    val subcity: String,
    val woreda: String,
    val address: String,
    val instructions: String?,
)

/** One page of a paginated API response. */
data class PageResult<T>(
    val items: List<T>,
    val page: Int,
    val limit: Int,
    val total: Int,
    val totalPages: Int,
)
