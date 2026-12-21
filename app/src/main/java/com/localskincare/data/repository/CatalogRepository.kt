package com.localskincare.data.repository

import com.localskincare.data.remote.CatalogApi
import com.localskincare.data.remote.toModel
import com.localskincare.models.PageResult
import com.localskincare.models.Product
import com.localskincare.models.SkincareCategory

/** Reads the public catalog: categories, products, featured products and details. */
class CatalogRepository(private val api: CatalogApi) {
    suspend fun categories(): List<SkincareCategory> =
        api.categories().categories.map { it.toModel() }

    suspend fun products(
        page: Int = 1,
        limit: Int = 12,
        categoryId: Int? = null,
        search: String? = null,
        sort: String? = null,
    ): PageResult<Product> {
        val response = api.products(
            page = page,
            limit = limit,
            category = categoryId?.toString(),
            search = search?.trim()?.takeIf { it.isNotEmpty() },
            sort = sort,
        )
        return PageResult(
            items = response.products.map { it.toModel() },
            page = response.pagination.page,
            limit = response.pagination.limit,
            total = response.pagination.total,
            totalPages = response.pagination.totalPages,
        )
    }

    suspend fun featured(limit: Int = 4): List<Product> =
        api.featured(limit).products.map { it.toModel() }

    suspend fun product(id: Int): Product = api.product(id).product.toModel()
}
