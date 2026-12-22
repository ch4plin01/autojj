using AutoJJ.Domain.Common;
using AutoJJ.Domain.Events;

namespace AutoJJ.Domain.Entities;

public enum ProjectStatus
{
    Draft,
    Processing,
    Ready,
    Rendering,
    Completed,
    Failed
}

public class Project : BaseEntity
{
    private Project() { } // EF Core

    public Guid UserId { get; private set; }
    public string Title { get; private set; } = default!;
    public ProjectStatus Status { get; private set; } = ProjectStatus.Draft;
    public string? ThumbnailKey { get; private set; }
    public double DurationSeconds { get; private set; }
    public Guid? ActiveTemplateId { get; private set; }
    public BeatAnalysisData? BeatAnalysis { get; private set; }

    // Navigation
    public ICollection<MediaFile> MediaFiles { get; private set; } = [];
    public ICollection<RenderJob> RenderJobs { get; private set; } = [];
    public TimelineData? Timeline { get; private set; }

    public static Project Create(Guid userId, string title)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(title);

        var project = new Project
        {
            UserId = userId,
            Title = title.Trim(),
        };
        project.AddDomainEvent(new ProjectCreatedEvent(project.Id, userId));
        return project;
    }

    public void UpdateTitle(string title)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(title);
        Title = title.Trim();
        MarkUpdated();
    }

    public void SetBeatAnalysis(BeatAnalysisData analysis)
    {
        BeatAnalysis = analysis;
        Status = ProjectStatus.Ready;
        MarkUpdated();
        AddDomainEvent(new BeatAnalysisCompletedEvent(Id, analysis.Bpm));
    }

    public void SetTemplate(Guid templateId)
    {
        ActiveTemplateId = templateId;
        MarkUpdated();
    }

    public void SetTimeline(TimelineData timeline, double durationSeconds)
    {
        Timeline = timeline;
        DurationSeconds = durationSeconds;
        MarkUpdated();
    }

    public void StartRendering()
    {
        Status = ProjectStatus.Rendering;
        MarkUpdated();
    }

    public void MarkCompleted()
    {
        Status = ProjectStatus.Completed;
        MarkUpdated();
    }

    public void MarkFailed()
    {
        Status = ProjectStatus.Failed;
        MarkUpdated();
    }
}

/// <summary>
/// Value object — stored as JSON in PostgreSQL.
/// </summary>
public record BeatAnalysisData(
    double Bpm,
    double[] Beats,
    double[] Chorus,
    double[] BassDrops,
    IntensityPoint[] Intensity,
    string Genre,
    double DurationSeconds
);

public record IntensityPoint(double Time, double Value);

/// <summary>
/// Serialised timeline state — stored as JSON.
/// </summary>
public record TimelineData(TimelineClipData[] Clips);

public record TimelineClipData(
    Guid MediaFileId,
    int TrackIndex,
    double StartTime,
    double EndTime,
    double ClipInPoint,
    double ClipOutPoint,
    double Speed,
    string? TransitionIn,   // JSON serialised TransitionConfig
    string? TransitionOut,
    string[]? Effects,      // JSON serialised EffectConfig[]
    string? CameraMotion    // JSON serialised CameraMotionConfig
);
