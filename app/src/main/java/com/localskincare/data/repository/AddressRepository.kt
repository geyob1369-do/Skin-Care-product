package com.localskincare.data.repository

import com.localskincare.data.remote.AddressApi
import com.localskincare.data.remote.ApiException
import com.localskincare.data.remote.toDto
import com.localskincare.data.remote.toModel
import com.localskincare.models.AddressInput
import com.localskincare.models.SavedAddress

/** Saved delivery addresses of the signed-in customer. */
class AddressRepository(
    private val api: AddressApi,
    private val authRepository: AuthRepository,
) {
    suspend fun addresses(): List<SavedAddress> = handleApi {
        api.addresses().addresses.map { it.toModel() }
    }

    suspend fun create(input: AddressInput): SavedAddress = handleApi {
        api.create(input.toDto(isDefault = input.isDefault)).address.toModel()
    }

    suspend fun update(id: Int, input: AddressInput, isDefault: Boolean? = null): SavedAddress =
        handleApi {
            api.update(id, input.toDto(isDefault = isDefault)).address.toModel()
        }

    suspend fun setDefault(id: Int, input: AddressInput): SavedAddress =
        handleApi { api.update(id, input.toDto(isDefault = true)).address.toModel() }

    suspend fun delete(id: Int) = handleApi { api.delete(id) }

    private suspend fun <T> handleApi(block: suspend () -> T): T = try {
        block()
    } catch (err: ApiException) {
        authRepository.handleApiFailure(err)
        throw err
    }
}
