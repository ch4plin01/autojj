namespace AutoJJ.Application.Common.Interfaces;

public interface IStorageService
{
    /// <summary>Generate a pre-signed URL for direct client uploads.</summary>
    Task<SignedUploadUrl> GenerateUploadUrlAsync(
        string storageKey,
        string contentType,
        TimeSpan expiry,
        CancellationToken ct = default);

    /// <summary>Generate a time-limited public download URL.</summary>
    Task<string> GenerateDownloadUrlAsync(
        string storageKey,
        TimeSpan expiry,
        CancellationToken ct = default);

    Task DeleteAsync(string storageKey, CancellationToken ct = default);

    Task<bool> ExistsAsync(string storageKey, CancellationToken ct = default);

    /// <summary>
    /// Copy an object within the same bucket (e.g. thumbnail → final key).
    /// </summary>
    Task CopyAsync(string sourceKey, string destinationKey, CancellationToken ct = default);
}

public record SignedUploadUrl(string Url, string StorageKey, string MediaFileId);
