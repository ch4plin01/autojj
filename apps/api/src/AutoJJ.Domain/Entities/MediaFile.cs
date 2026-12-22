using AutoJJ.Domain.Common;

namespace AutoJJ.Domain.Entities;

public enum MediaType { Video, Audio, Image }

public class MediaFile : BaseEntity
{
    private MediaFile() { } // EF Core

    public Guid ProjectId { get; private set; }
    public MediaType Type { get; private set; }
    public string FileName { get; private set; } = default!;
    public long FileSize { get; private set; }
    public string MimeType { get; private set; } = default!;
    public string StorageKey { get; private set; } = default!;
    public double? DurationSeconds { get; private set; }
    public int? Width { get; private set; }
    public int? Height { get; private set; }
    public double? Fps { get; private set; }
    public string? ThumbnailKey { get; private set; }

    /// <summary>AI scene quality score 0-100.</summary>
    public int? SceneScore { get; private set; }

    public bool IsProcessed { get; private set; }

    // Navigation
    public Project Project { get; private set; } = default!;

    public static MediaFile Create(
        Guid projectId,
        MediaType type,
        string fileName,
        long fileSize,
        string mimeType,
        string storageKey)
    {
        return new MediaFile
        {
            ProjectId = projectId,
            Type = type,
            FileName = fileName,
            FileSize = fileSize,
            MimeType = mimeType,
            StorageKey = storageKey,
        };
    }

    public void SetMetadata(
        double? durationSeconds,
        int? width,
        int? height,
        double? fps)
    {
        DurationSeconds = durationSeconds;
        Width = width;
        Height = height;
        Fps = fps;
        IsProcessed = true;
        MarkUpdated();
    }

    public void SetThumbnail(string thumbnailKey)
    {
        ThumbnailKey = thumbnailKey;
        MarkUpdated();
    }

    public void SetSceneScore(int score)
    {
        SceneScore = Math.Clamp(score, 0, 100);
        MarkUpdated();
    }
}
