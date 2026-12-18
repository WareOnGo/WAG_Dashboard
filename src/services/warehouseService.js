import axios from 'axios';
import { apiClient } from './apiClient.js';

export const warehouseService = {
  getVoiceNotePlayback: (recordId, noteId) => apiClient.get(
    (typeof recordId === 'number' ? '/warehouses/' : '/staging/') +
    encodeURIComponent(recordId) + '/voice-notes/' + encodeURIComponent(noteId) + '/playback',
  ),
  /** Distinct location and type suggestions across all dashboard listings. */
  getFilterOptions: async () => apiClient.get('/warehouses/filter-options'),

  /**
   * Get a page of warehouses with server-side filtering/sorting/pagination.
   * @param {Object} params - { page, limit, sortBy, sortOrder, search, city, state,
   *   zone, warehouseType, warehouseOwnerType, availability, isBroker, uploadedBy,
   *   contactPerson, listing_type, status,
   *   landType, visibility, fireNoc, minArea, maxArea, minRate, maxRate }
   *   With `search`, rows come back in relevance order (or pasted order for a
   *   comma- or line-separated ID list) unless `sortBy` is given.
   * @returns {Promise<{ data: Array, pagination: { page, limit, total, totalPages },
   *   search?: { mode: 'ids', requested, missingIds: string[], excludedIds: string[] } }>}
   *   `search` is present only for a pasted ID list.
   */
  list: async (params = {}) => {
    return apiClient.get('/warehouses', { params });
  },

  /**
   * Get coordinates ({ id, lat, lng }) for ALL warehouses matching the given filters
   * (no pagination) — used to keep the map complete while the list view pages.
   * @param {Object} params - Same filter params as `list` (paging/sort ignored server-side)
   * @returns {Promise<Array<{ id: number, lat: number, lng: number }>>}
   */
  getCoordinates: async (params = {}) => {
    return apiClient.get('/warehouses/coordinates', { params });
  },

  /**
   * Get ALL warehouses as a flat array (full objects, no pagination).
   * For full-data consumers. Dashboard listings use `list()` and maps use the
   * bounded geo service instead. Unwraps the paginated envelope.
   * @returns {Promise<Array>} Array of warehouse objects with nested WarehouseData
   */
  getAll: async () => {
    const res = await apiClient.get('/warehouses', { params: { all: 'true' } });
    return Array.isArray(res) ? res : (res?.data ?? []);
  },

  /**
   * Get specific warehouses by id (full objects, no pagination). Used by the
   * PPT/itinerary tools to resolve a handful of IDs without pulling the whole
   * table like `getAll()` does. Unwraps the paginated envelope.
   * @param {string|number[]} ids - Comma-separated id string or array of ids
   * @returns {Promise<Array>} Matching warehouse objects
   */
  getByIds: async (ids, { signal } = {}) => {
    const csv = Array.isArray(ids) ? ids.join(',') : String(ids);
    const res = await apiClient.get('/warehouses', {
      signal,
      params: {
        ids: csv,
        all: 'true',
        // The PPT picker needs these to group images by Indoor/Outdoor/Documents
        // and to pre-tick the layout drawings. Without them
        // groupImagesByClassification returns null, the picker falls back to one
        // flat grid where every tile counts as a photograph, and a CAD drawing
        // clicked there is sent as a photograph — so it lands in the photo grid
        // instead of getting its own Layout slide.
        //
        // Cheap here despite `all=true`, because this endpoint is only ever called
        // with an explicit id list.
        includeImageLabels: 'true',
      },
    });
    return Array.isArray(res) ? res : (res?.data ?? []);
  },

  /**
   * Create a new warehouse
   * @param {Object} warehouseData - Warehouse data with nested warehouseData
   * @returns {Promise} Created warehouse object
   */
  create: async (warehouseData) => {
    const { submissionKey, ...payload } = warehouseData;
    if (!submissionKey) return apiClient.post('/warehouses', payload);
    return apiClient.post('/warehouses', payload, {
      headers: { 'Idempotency-Key': submissionKey },
    });
  },

  /**
   * Update an existing warehouse
   * @param {number} id - Warehouse ID
   * @param {Object} warehouseData - Updated warehouse data with nested warehouseData
   * @returns {Promise} Updated warehouse object
   */
  update: async (id, warehouseData) => {
    return apiClient.put(`/warehouses/${id}`, warehouseData);
  },

  /**
   * Delete a warehouse
   * @param {number} id - Warehouse ID
   * @returns {Promise} No content (204 status)
   */
  delete: async (id) => {
    // Use the underlying axios instance for delete to get full response
    const axiosInstance = apiClient.getAxiosInstance();
    const response = await axiosInstance.delete(`/warehouses/${id}`);
    return response;
  },

  /**
   * Get contact number for a specific warehouse (triggers audit log)
   * @param {number} warehouseId - Warehouse ID
   * @param {string} reason - Which deal the number is needed for. Required by the
   *   backend and stored on the audit entry, so every reveal has a stated purpose.
   * @returns {Promise} Object containing contactNumber and contactPerson
   */
  getContactNumber: async (warehouseId, reason) => {
    return apiClient.get(`/warehouses/${warehouseId}/contact-number`, {
      params: { reason },
    });
  },

  /**
   * Get a single full warehouse by id, including WarehouseData and computed
   * WarehouseProximity. Used by map popups and warehouse view/edit details.
   * @param {number} id
   * @param {{ signal?: AbortSignal }} options
   * @returns {Promise<Object>} Full warehouse object
   */
  getById: async (id, { signal } = {}) => {
    return apiClient.get(`/warehouses/${id}`, { signal });
  },

  // --- Visit notes (site-visit log per warehouse) ---

  /**
   * List visit notes for a warehouse, newest visit first.
   * @param {number} warehouseId
   * @returns {Promise<Array>} Visit note rows
   */
  listVisitNotes: async (warehouseId) => {
    return apiClient.get(`/warehouses/${warehouseId}/visit-notes`);
  },

  /**
   * Add a visit note to a warehouse.
   * @param {number} warehouseId
   * @param {Object} data - { client, clientPoc, wareOnGoPoc, visitDate (YYYY-MM-DD), clientFeedback, pocFeedback }
   * @returns {Promise<Object>} Created note
   */
  createVisitNote: async (warehouseId, data) => {
    return apiClient.post(`/warehouses/${warehouseId}/visit-notes`, data);
  },

  /**
   * Update a visit note (partial payload allowed).
   * @param {number} warehouseId
   * @param {number} noteId
   * @param {Object} data
   * @returns {Promise<Object>} Updated note
   */
  updateVisitNote: async (warehouseId, noteId, data) => {
    return apiClient.put(`/warehouses/${warehouseId}/visit-notes/${noteId}`, data);
  },

  /**
   * Delete a visit note. Admin-only on the server.
   * @param {number} warehouseId
   * @param {number} noteId
   * @returns {Promise} No content
   */
  deleteVisitNote: async (warehouseId, noteId) => {
    return apiClient.delete(`/warehouses/${warehouseId}/visit-notes/${noteId}`);
  },

  // --- Staging / review (admin-only) ---

  /**
   * List staged submissions (review queue).
   * @param {Object} params - { reviewStatus?, page?, limit? }
   * @returns {Promise} Array of staged rows
   */
  listStaged: async (params = {}) => {
    return apiClient.get('/staging', { params });
  },

  /**
   * Get a single staged submission.
   * @param {string} id - Staged row uuid
   * @returns {Promise} Staged row
   */
  getStaged: async (id) => {
    return apiClient.get(`/staging/${id}`);
  },

  /**
   * Apply reviewer edits to a staged submission (the row stays PENDING).
   * @param {string} id - Staged row uuid
   * @param {Object} data - Partial warehouse payload (may include nested warehouseData)
   * @returns {Promise} Updated staged row
   */
  updateStaged: async (id, data) => {
    return apiClient.patch(`/staging/${id}`, data);
  },

  /**
   * Approve a staged submission (promotes it to the master Warehouse table).
   * @param {string} id - Staged row uuid
   * @returns {Promise} The created master warehouse
   */
  approveStaged: async (id) => {
    return apiClient.post(`/staging/${id}/approve`);
  },

  /**
   * Reject a staged submission with a reason.
   * @param {string} id - Staged row uuid
   * @param {string} rejectionReason - Required note explaining the rejection
   * @returns {Promise} Updated staged row
   */
  rejectStaged: async (id, rejectionReason) => {
    return apiClient.post(`/staging/${id}/reject`, { rejectionReason });
  },

  /**
   * Move an approved/rejected submission back to PENDING (revoke / un-reject).
   * Revoking an approved one also removes the warehouse it created from the master list.
   * @param {string} id - Staged row uuid
   * @returns {Promise} Updated staged row (PENDING)
   */
  reopenStaged: async (id) => {
    return apiClient.post(`/staging/${id}/reopen`);
  },

  /**
   * Delete a staged submission (does not remove a promoted master warehouse).
   * @param {string} id - Staged row uuid
   * @returns {Promise} No content
   */
  deleteStaged: async (id) => {
    return apiClient.delete(`/staging/${id}`);
  },

  /**
   * Get the auto-approve ("autopilot") state. Visible to any reviewer.
   * @returns {Promise<{ enabled: boolean }>}
   */
  getAutoApprove: async () => {
    return apiClient.get('/staging/settings/auto-approve');
  },

  /**
   * Toggle auto-approve ("autopilot"). Admin-only on the server.
   * @param {boolean} enabled
   * @returns {Promise<{ enabled: boolean }>}
   */
  setAutoApprove: async (enabled) => {
    return apiClient.patch('/staging/settings/auto-approve', { enabled });
  },

  /**
   * Get presigned URL for file upload
   * @param {string} contentType - MIME type of the file to upload
   * @returns {Promise} Object containing uploadUrl and imageUrl
   */
  getPresignedUrl: async (contentType) => {
    return apiClient.post('/warehouses/presigned-url', {
      contentType
    });
  },

  /**
   * Upload file directly to R2 storage using presigned URL
   * @param {string} uploadUrl - Presigned URL for upload
   * @param {File} file - File object to upload
   * @returns {Promise} Upload response
   */
  uploadFileToR2: async (uploadUrl, file) => {
    try {
      // Create a separate axios instance for R2 upload to avoid interceptors
      const response = await axios.put(uploadUrl, file, {
        headers: {
          'Content-Type': file.type,
        },
        // Don't include default headers that might interfere with R2
        transformRequest: [(data) => data],
      });
      return response;
    } catch (error) {
      // Handle R2-specific upload errors
      if (error.response) {
        const { status } = error.response;
        switch (status) {
          case 403:
            error.message = 'Upload forbidden - invalid or expired presigned URL';
            break;
          case 413:
            error.message = 'File too large for upload';
            break;
          default:
            error.message = 'File upload failed';
        }
      } else if (error.request) {
        error.message = 'Network error during file upload';
      } else {
        error.message = 'File upload configuration error';
      }
      throw error;
    }
  },
};
