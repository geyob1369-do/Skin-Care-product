package com.localskincare.data.remote

import com.localskincare.models.AddressInput
import com.localskincare.models.BankAccountInfo
import com.localskincare.models.Cart
import com.localskincare.models.CartItem
import com.localskincare.models.CustomerProfile
import com.localskincare.models.DeliveryDetails
import com.localskincare.models.DeliveryInput
import com.localskincare.models.OrderDetail
import com.localskincare.models.OrderItem
import com.localskincare.models.OrderStatusEvent
import com.localskincare.models.OrderSummary
import com.localskincare.models.PaymentInfo
import com.localskincare.models.Product
import com.localskincare.models.ProductImageTone
import com.localskincare.models.SavedAddress
import com.localskincare.models.SkincareCategory

// DTO -> app model mapping. The UI never reads DTOs directly.

private val imageTones = ProductImageTone.entries

fun CategoryDto.toModel(): SkincareCategory = SkincareCategory(
    id = id,
    name = name,
    description = description,
    imageUrl = imageUrl,
)

fun ProductDto.toModel(): Product {
    val primaryImage = images.firstOrNull { it.isPrimary }?.imageUrl
        ?: images.firstOrNull()?.imageUrl
        ?: imageUrl
    return Product(
        id = id,
        slug = slug,
        name = name,
        description = description.orEmpty(),
        categoryId = category.id,
        category = category.name,
        priceEtb = price,
        rating = rating.toFloat(),
        imageUrl = primaryImage,
        imageTone = imageTones[Math.floorMod(category.id, imageTones.size)],
        availableQuantity = stockQuantity,
        isAvailable = isAvailable,
    )
}

fun CustomerDto.toModel(): CustomerProfile = CustomerProfile(
    id = id,
    fullName = fullName,
    email = email,
    phone = phone,
    emailVerified = emailVerified,
    createdAt = createdAt,
)

fun CartItemDto.toModel(): CartItem = CartItem(
    id = id,
    productId = productId,
    productName = productName,
    imageUrl = imageUrl,
    unitPrice = unitPrice,
    quantity = quantity,
    subtotal = subtotal,
    stockQuantity = stockQuantity,
    isAvailable = isAvailable,
)

fun CartDto.toModel(): Cart = Cart(
    id = id,
    items = items.map { it.toModel() },
    totalItems = totalItems,
    subtotal = subtotal,
)

fun PaymentDto.toModel(): PaymentInfo = PaymentInfo(
    id = id,
    paymentMethod = paymentMethod,
    status = status,
    amount = amount,
    currency = currency,
    transactionReference = transactionReference,
    gatewayTransactionId = gatewayTransactionId,
    provider = provider,
    providerReference = providerReference,
    providerStatus = providerStatus,
    providerPaymentMethod = providerPaymentMethod,
    simulated = simulated || provider == "simulated",
    bankName = bankName,
    hasReceipt = hasReceipt,
    receiptUploadedAt = receiptUploadedAt,
    statusMessage = statusMessage,
    rejectionReason = rejectionReason,
    createdAt = createdAt,
    verifiedAt = verifiedAt,
)

fun OrderStatusHistoryDto.toModel(): OrderStatusEvent = OrderStatusEvent(
    id = id,
    fromStatus = fromStatus,
    toStatus = toStatus,
    reason = reason,
    createdAt = createdAt,
)

fun AddressDto.toModel(): SavedAddress = SavedAddress(
    id = id,
    label = label,
    recipientName = recipientName,
    phone = phone,
    region = region,
    city = city,
    subcity = subcity,
    woreda = woreda,
    address = address,
    instructions = instructions,
    isDefault = isDefault,
    createdAt = createdAt,
)

fun AddressInput.toDto(isDefault: Boolean? = null): AddressRequestDto = AddressRequestDto(
    label = label,
    recipientName = recipientName,
    phone = phone,
    region = region,
    city = city,
    subcity = subcity,
    woreda = woreda,
    address = address,
    instructions = instructions,
    isDefault = isDefault,
)

fun BankAccountDto.toModel(): BankAccountInfo = BankAccountInfo(
    id = id,
    bankName = bankName,
    accountHolderName = accountHolderName,
    accountNumber = accountNumber,
    instructions = instructions,
)

fun OrderDto.toSummary(): OrderSummary = OrderSummary(
    id = id,
    orderReference = orderReference,
    status = status,
    currency = currency,
    subtotal = subtotal,
    deliveryFee = deliveryFee,
    total = total,
    createdAt = createdAt,
    payment = payment?.toModel(),
)

fun DeliveryDto.toModel(): DeliveryDetails = DeliveryDetails(
    recipientName = recipientName,
    phone = phone,
    region = region,
    city = city,
    subcity = subcity,
    woreda = woreda,
    address = address,
    instructions = instructions,
)

fun OrderItemDto.toModel(): OrderItem = OrderItem(
    id = id,
    productId = productId,
    productName = productName,
    unitPrice = unitPrice,
    quantity = quantity,
    lineSubtotal = lineSubtotal,
)

fun OrderDto.toDetail(): OrderDetail {
    val deliveryDetails = delivery?.toModel() ?: DeliveryDetails(
        recipientName = "",
        phone = "",
        region = null,
        city = null,
        subcity = null,
        woreda = null,
        address = "",
        instructions = null,
    )
    return OrderDetail(
        id = id,
        orderReference = orderReference,
        status = status,
        currency = currency,
        subtotal = subtotal,
        deliveryFee = deliveryFee,
        total = total,
        createdAt = createdAt,
        updatedAt = updatedAt,
        cancelledAt = cancelledAt,
        delivery = deliveryDetails,
        items = items.map { it.toModel() },
        payment = payments.firstOrNull()?.toModel() ?: payment?.toModel(),
        payments = payments.map { it.toModel() },
        statusHistory = statusHistory.map { it.toModel() },
        canPay = canPay ?: false,
        canCancel = canCancel ?: false,
    )
}

fun DeliveryInput.toDto(): DeliveryRequestDto = DeliveryRequestDto(
    recipientName = recipientName,
    phone = phone,
    region = region,
    city = city,
    subcity = subcity,
    woreda = woreda,
    address = address,
    instructions = instructions,
)
