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
    val providerReference: String? = null,
    val providerStatus: String? = null,
    val providerPaymentMethod: String? = null,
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

    /** A Chapa test-mode payment started but not yet confirmed by the server. */
    val isChapaPending: Boolean
        get() = provider == "chapa" && status == "pending"
}

/** One payment method that Chapa offers for this merchant (ETB only). */
data class ChapaMethodInfo(
    val slug: String,
    val name: String,
    val logo: String? = null,
    val isMobileMoney: Boolean = false,
    val minAmount: Double? = null,
    val maxAmount: Double? = null,
)

/** Chapa methods from the backend. `configured=false` means Chapa is off. */
data class ChapaOptions(
    val configured: Boolean,
    val methods: List<ChapaMethodInfo>,
)

/** Result of starting a Chapa hosted checkout. */
data class ChapaInitiateInfo(
    val payment: PaymentInfo,
    val checkoutUrl: String,
    val providerReference: String?,
    val expiresAt: String?,
)

/** Result of asking the backend to verify a Chapa payment with Chapa. */
data class ChapaVerifyInfo(
    val outcome: String,
    val issueType: String?,
    val reason: String?,
    val payment: PaymentInfo,
    val orderStatus: String?,
)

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
