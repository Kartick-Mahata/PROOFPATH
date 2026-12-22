class ProofpathError(Exception):
    """Base application error carrying safe HTTP status and error code."""

    status_code: int = 500
    error_code: str = "internal_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class ConfigurationError(ProofpathError):
    """Raised when required security configuration is missing or invalid."""

    status_code = 500
    error_code = "configuration_error"


class AuthenticationError(ProofpathError):
    """Raised when credentials or bearer tokens are missing, invalid, or expired."""

    status_code = 401
    error_code = "authentication_failed"


class AuthorizationError(ProofpathError):
    """Raised when an authenticated actor lacks required permissions or is inactive."""

    status_code = 403
    error_code = "forbidden"


class NotFoundError(ProofpathError):
    """Raised when a requested resource does not exist."""

    status_code = 404
    error_code = "not_found"


class ConflictError(ProofpathError):
    """Raised when a uniqueness or state invariant prevents creation."""

    status_code = 409
    error_code = "conflict"


class PayloadTooLargeError(ProofpathError):
    """Raised when an uploaded payload exceeds MAX_UPLOAD_MB."""

    status_code = 413
    error_code = "payload_too_large"


class UnsupportedMediaError(ProofpathError):
    """Raised when a file extension, MIME type, or content header is disallowed."""

    status_code = 415
    error_code = "unsupported_media_type"


class InvalidUploadError(ProofpathError):
    """Raised when an upload is empty, malformed, or unsafe."""

    status_code = 422
    error_code = "invalid_upload"


class RateLimitExceededError(ProofpathError):
    """Raised when an authentication endpoint exceeds its sliding-window limit."""

    status_code = 429
    error_code = "rate_limit_exceeded"

    def __init__(self, message: str, *, retry_after_seconds: int = 1) -> None:
        super().__init__(message)
        self.retry_after_seconds = max(1, retry_after_seconds)
