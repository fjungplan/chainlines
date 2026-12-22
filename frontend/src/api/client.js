import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  // Custom parameter serialization for FastAPI (handles arrays as repeated keys: status=A&status=B)
  paramsSerializer: {
    serialize: (params) => {
      const searchParams = new URLSearchParams();
      for (const key in params) {
        const value = params[key];
        if (Array.isArray(value)) {
          value.forEach(v => searchParams.append(key, v));
        } else if (value !== undefined && value !== null) {
          searchParams.append(key, value);
        }
      }
      return searchParams.toString();
    }
  },
});

let isRefreshing = false;
let refreshSubscribers = [];

const subscribeTokenRefresh = (onSuccess, onError) => {
  refreshSubscribers.push({ onSuccess, onError });
};

const onTokenRefreshed = (token) => {
  const subscribers = refreshSubscribers;
  refreshSubscribers = [];
  subscribers.forEach(({ onSuccess }) => onSuccess(token));
};

const onTokenRefreshFailed = (error) => {
  const subscribers = refreshSubscribers;
  refreshSubscribers = [];
  subscribers.forEach(({ onError }) => onError(error));
};

// Request interceptor: add access token to all requests
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('accessToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: handle 401 and refresh token
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (originalRequest && error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      if (isRefreshing) {
        // Wait for the in-flight token refresh to settle
        return new Promise((resolve, reject) => {
          subscribeTokenRefresh(
            (token) => {
              originalRequest.headers.Authorization = `Bearer ${token}`;
              resolve(apiClient(originalRequest));
            },
            (refreshError) => {
              reject(refreshError);
            }
          );
        });
      }

      isRefreshing = true;

      try {
        const refreshToken = localStorage.getItem('refreshToken');
        if (!refreshToken) {
          throw new Error('No refresh token');
        }

        const response = await axios.post(
          `${API_BASE_URL}/api/v1/auth/refresh`,
          { refresh_token: refreshToken }
        );

        const { access_token, refresh_token: new_refresh_token } = response.data;

        localStorage.setItem('accessToken', access_token);
        localStorage.setItem('refreshToken', new_refresh_token);

        apiClient.defaults.headers.Authorization = `Bearer ${access_token}`;
        originalRequest.headers.Authorization = `Bearer ${access_token}`;

        onTokenRefreshed(access_token);

        return apiClient(originalRequest);
      } catch (refreshError) {
        // Reject and clear queued requests before redirecting
        onTokenRefreshFailed(refreshError);

        // Clear auth and redirect to login
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        window.location.href = '/login';

        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    // Handle common errors
    if (error.response?.status === 404) {
      console.error('Resource not found');
    }

    return Promise.reject(error);
  }
);

export default apiClient;
