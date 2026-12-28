package com.localskincare.data.remote

import kotlinx.serialization.Serializable

// Error envelope: { "error": { "status": 400, "message": "..." } }
@Serializable
data class ApiErrorEnvelope(val error: ApiErrorBody)

@Serializable
data class ApiErrorBody(val status: Int = 0, val message: String = "", val code: String? = null)

// Catalog
@Serializable
data class CategoryDto(
    val id: Int,
    val name: String,
    val description: String? = null,
    val imageUrl: String? = null,
)

@Serializable
data class CategoriesResponseDto(val categories: List<CategoryDto> = emptyList())

@Serializable
data class ProductCategoryDto(val id: Int, val name: String)

@Serializable
data class ProductImageDto(
    val id: Int,
    val imageUrl: String,
    val isPrimary: Boolean = false,
)

@Serializable
data class ProductDto(
    val id: Int,
    val slug: String,
    val name: String,
    val description: String? = null,
    val price: Double,
    val stockQuantity: Int = 0,
    val rating: Double = 0.0,
    val isAvailable: Boolean = true,
    val category: ProductCategoryDto,
    val images: List<ProductImageDto> = emptyList(),
    val imageUrl: String? = null,
)

@Serializable
data class PaginationDto(
    val page: Int = 1,
    val limit: Int = 10,
    val total: Int = 0,
    val totalPages: Int = 0,
)

@Serializable
data class ProductsResponseDto(
    val products: List<ProductDto> = emptyList(),
    val pagination: PaginationDto = PaginationDto(),
)

@Serializable
data class FeaturedResponseDto(val products: List<ProductDto> = emptyList())

@Serializable
data class ProductResponseDto(val product: ProductDto)

// Authentication and profile
@Serializable
data class CustomerDto(
    val id: Int,
    val fullName: String,
    val email: String,
    val phone: String? = null,
    val emailVerified: Boolean = false,
    val createdAt: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class AuthResponseDto(
    val customer: CustomerDto,
    val token: String,
    val tokenType: String = "Bearer",
    val expiresIn: String? = null,
    val message: String? = null,
)

@Serializable
data class CustomerResponseDto(val customer: CustomerDto)

@Serializable
data class RegisterRequestDto(
    val fullName: String,
    val email: String,
    val phone: String? = null,
    val password: String,
)

@Serializable
data class LoginRequestDto(
    val email: String,
    val password: String,
)

@Serializable
data class UpdateProfileRequestDto(
    val fullName: String,
    val phone: String? = null,
)

// Saved delivery addresses
@Serializable
data class AddressDto(
    val id: Int,
    val label: String? = null,
    val recipientName: String,
    val phone: String,
    val region: String,
    val city: String,
    val subcity: String,
    val woreda: String,
    val address: String,
    val instructions: String? = null,
    val isDefault: Boolean = false,
    val createdAt: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class AddressesResponseDto(val addresses: List<AddressDto> = emptyList())

@Serializable
data class AddressResponseDto(val address: AddressDto)

@Serializable
data class AddressRequestDto(
    val label: String? = null,
    val recipientName: String,
    val phone: String,
    val region: String,
    val city: String,
    val subcity: String,
    val woreda: String,
    val address: String,
    val instructions: String? = null,
    val isDefault: Boolean? = null,
)

@Serializable
data class DeletedResponseDto(val deleted: Boolean = true, val id: Int? = null)

// Payments
@Serializable
data class BankAccountDto(
    val id: Int,
    val bankName: String,
    val accountHolderName: String,
    val accountNumber: String,
    val instructions: String? = null,
)

@Serializable
data class BankAccountsResponseDto(val bankAccounts: List<BankAccountDto> = emptyList())

@Serializable
data class PaymentDto(
    val id: Int,
    val orderId: Int? = null,
    val paymentMethod: String,
    val status: String,
    val amount: Double = 0.0,
    val currency: String = "ETB",
    val transactionReference: String? = null,
    val gatewayTransactionId: String? = null,
    val provider: String? = null,
    val providerReference: String? = null,
    val providerMode: String? = null,
    val providerPaymentMethod: String? = null,
    val providerStatus: String? = null,
    val checkoutExpiresAt: String? = null,
    val simulated: Boolean = false,
    val bankName: String? = null,
    val hasReceipt: Boolean = false,
    val receiptUploadedAt: String? = null,
    val statusMessage: String? = null,
    val rejectionReason: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val verifiedAt: String? = null,
)

@Serializable
data class PaymentResponseDto(val payment: PaymentDto)

@Serializable
data class SubmitBankTransferRequestDto(
    val orderId: Int,
    val bankName: String,
    val transactionReference: String,
)

@Serializable
data class InitiateSimulatedRequestDto(val orderId: Int)

@Serializable
data class CompleteSimulatedRequestDto(val result: String)

@Serializable
data class SimulationDto(
    val simulated: Boolean = true,
    val provider: String? = null,
    val notice: String? = null,
    val orderId: Int? = null,
    val amount: Double = 0.0,
    val currency: String = "ETB",
)

@Serializable
data class SimulatedInitiateResponseDto(
    val payment: PaymentDto,
    val simulation: SimulationDto? = null,
)

@Serializable
data class SimulatedOrderSummaryDto(
    val id: Int,
    val orderReference: String,
    val status: String,
    val total: Double = 0.0,
    val currency: String = "ETB",
)

@Serializable
data class SimulatedCompleteResponseDto(
    val outcome: String,
    val simulated: Boolean = true,
    val gatewayReference: String? = null,
    val payment: PaymentDto,
    val order: SimulatedOrderSummaryDto? = null,
)

// Chapa hosted checkout (test mode). Amounts are always set by the server.
@Serializable
data class ChapaMethodDto(
    val slug: String,
    val name: String,
    val logo: String? = null,
    val isMobileMoney: Boolean = false,
    val minAmount: Double? = null,
    val maxAmount: Double? = null,
)

@Serializable
data class ChapaMethodsResponseDto(
    val provider: String = "chapa",
    val configured: Boolean = false,
    val mode: String = "test",
    val currency: String = "ETB",
    val methods: List<ChapaMethodDto> = emptyList(),
)

@Serializable
data class InitiateChapaRequestDto(
    val orderId: Int,
    val preferredPaymentMethods: List<String>? = null,
)

@Serializable
data class ChapaInitiateResponseDto(
    val payment: PaymentDto,
    val checkoutUrl: String,
    val provider: String? = null,
    val providerReference: String? = null,
    val mode: String? = null,
    val expiresAt: String? = null,
)

@Serializable
data class ChapaOrderSummaryDto(
    val id: Int,
    val orderReference: String = "",
    val status: String = "",
)

@Serializable
data class ChapaVerifyResponseDto(
    val outcome: String,
    val issueType: String? = null,
    val reason: String? = null,
    val payment: PaymentDto,
    val order: ChapaOrderSummaryDto? = null,
)

// Cart
@Serializable
data class CartItemDto(
    val id: Int,
    val productId: Int,
    val productName: String,
    val imageUrl: String? = null,
    val unitPrice: Double,
    val quantity: Int,
    val subtotal: Double,
    val stockQuantity: Int = 0,
    val isAvailable: Boolean = true,
)

@Serializable
data class CartDto(
    val id: Int? = null,
    val items: List<CartItemDto> = emptyList(),
    val totalItems: Int = 0,
    val subtotal: Double = 0.0,
)

@Serializable
data class CartResponseDto(val cart: CartDto)

@Serializable
data class AddCartItemRequestDto(val productId: Int, val quantity: Int)

@Serializable
data class UpdateCartItemRequestDto(val quantity: Int)

// Orders
@Serializable
data class DeliveryRequestDto(
    val recipientName: String,
    val phone: String,
    val region: String,
    val city: String,
    val subcity: String,
    val woreda: String,
    val address: String,
    val instructions: String? = null,
)

@Serializable
data class CheckoutRequestDto(val delivery: DeliveryRequestDto)

@Serializable
data class DeliveryDto(
    val recipientName: String,
    val phone: String,
    val region: String? = null,
    val city: String? = null,
    val subcity: String? = null,
    val woreda: String? = null,
    val address: String,
    val instructions: String? = null,
)

@Serializable
data class OrderItemDto(
    val id: Int,
    val productId: Int? = null,
    val productName: String,
    val unitPrice: Double,
    val quantity: Int,
    val lineSubtotal: Double,
)

/** Admin who changed the order status, or null for system/customer actions. */
@Serializable
data class StatusChangedByDto(
    val id: Int? = null,
    val fullName: String? = null,
    val role: String? = null,
)

@Serializable
data class OrderStatusHistoryDto(
    val id: Int,
    val fromStatus: String? = null,
    val toStatus: String,
    val reason: String? = null,
    val createdAt: String? = null,
    val changedBy: StatusChangedByDto? = null,
)

@Serializable
data class OrderDto(
    val id: Int,
    val orderReference: String,
    val status: String,
    val currency: String = "ETB",
    val subtotal: Double,
    val deliveryFee: Double,
    val total: Double,
    val createdAt: String,
    val updatedAt: String? = null,
    val cancelledAt: String? = null,
    val delivery: DeliveryDto? = null,
    val items: List<OrderItemDto> = emptyList(),
    val payment: PaymentDto? = null,
    val payments: List<PaymentDto> = emptyList(),
    val statusHistory: List<OrderStatusHistoryDto> = emptyList(),
    val canPay: Boolean? = null,
    val canCancel: Boolean? = null,
)

@Serializable
data class OrderResponseDto(val order: OrderDto)

@Serializable
data class OrdersResponseDto(
    val orders: List<OrderDto> = emptyList(),
    val pagination: PaginationDto = PaginationDto(),
)
