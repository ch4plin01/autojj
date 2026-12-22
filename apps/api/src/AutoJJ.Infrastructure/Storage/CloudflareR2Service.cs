using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using AutoJJ.Application.Common.Interfaces;
using Microsoft.Extensions.Options;

namespace AutoJJ.Infrastructure.Storage;

public class StorageOptions
{
    public string Endpoint { get; set; } = default!;
    public string AccessKey { get; set; } = default!;
    public string SecretKey { get; set; } = default!;
    public string BucketName { get; set; } = default!;
    public string PublicUrl { get; set; } = default!;
    public int UrlExpirySeconds { get; set; } = 3600;
}

public class CloudflareR2Service : IStorageService
{
    private readonly AmazonS3Client _client;
    private readonly StorageOptions _opts;

    public CloudflareR2Service(IOptions<StorageOptions> opts)
    {
        _opts = opts.Value;
        var credentials = new BasicAWSCredentials(_opts.AccessKey, _opts.SecretKey);
        var config = new AmazonS3Config
        {
            ServiceURL = _opts.Endpoint,
            ForcePathStyle = true, // Required for R2 and MinIO
        };
        _client = new AmazonS3Client(credentials, config);
    }

    public async Task<SignedUploadUrl> GenerateUploadUrlAsync(
        string storageKey,
        string contentType,
        TimeSpan expiry,
        CancellationToken ct = default)
    {
        var request = new GetPreSignedUrlRequest
        {
            BucketName = _opts.BucketName,
            Key = storageKey,
            Verb = HttpVerb.PUT,
            ContentType = contentType,
            Expires = DateTime.UtcNow.Add(expiry),
        };
        var url = await _client.GetPreSignedURLAsync(request);
        return new SignedUploadUrl(url, storageKey, string.Empty);
    }

    public async Task<string> GenerateDownloadUrlAsync(
        string storageKey,
        TimeSpan expiry,
        CancellationToken ct = default)
    {
        var request = new GetPreSignedUrlRequest
        {
            BucketName = _opts.BucketName,
            Key = storageKey,
            Verb = HttpVerb.GET,
            Expires = DateTime.UtcNow.Add(expiry),
        };
        return await _client.GetPreSignedURLAsync(request);
    }

    public async Task DeleteAsync(string storageKey, CancellationToken ct = default)
    {
        await _client.DeleteObjectAsync(_opts.BucketName, storageKey, ct);
    }

    public async Task<bool> ExistsAsync(string storageKey, CancellationToken ct = default)
    {
        try
        {
            await _client.GetObjectMetadataAsync(_opts.BucketName, storageKey, ct);
            return true;
        }
        catch (AmazonS3Exception ex) when (ex.StatusCode == System.Net.HttpStatusCode.NotFound)
        {
            return false;
        }
    }

    public async Task CopyAsync(string sourceKey, string destinationKey, CancellationToken ct = default)
    {
        var request = new CopyObjectRequest
        {
            SourceBucket = _opts.BucketName,
            SourceKey = sourceKey,
            DestinationBucket = _opts.BucketName,
            DestinationKey = destinationKey,
        };
        await _client.CopyObjectAsync(request, ct);
    }
}
