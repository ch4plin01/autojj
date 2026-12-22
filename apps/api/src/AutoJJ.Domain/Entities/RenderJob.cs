using AutoJJ.Domain.Common;
using AutoJJ.Domain.Events;

namespace AutoJJ.Domain.Entities;

public enum RenderStatus
{
    Queued,
    BeatAnalysis,
    SceneSelection,
    Compositing,
    Encoding,
    Uploading,
    Completed,
    Failed
}

public class RenderJob : BaseEntity
{
    private RenderJob() { } // EF Core

    public Guid ProjectId { get; private set; }
    public RenderStatus Status { get; private set; } = RenderStatus.Queued;
    public int Progress { get; private set; } // 0-100
    public string? OutputKey { get; private set; }
    public string? ErrorMessage { get; private set; }
    public string RenderConfigJson { get; private set; } = "{}";
    public DateTime? StartedAt { get; private set; }
    public DateTime? CompletedAt { get; private set; }

    // Navigation
    public Project Project { get; private set; } = default!;

    public static RenderJob Create(Guid projectId, string renderConfigJson)
    {
        var job = new RenderJob
        {
            ProjectId = projectId,
            RenderConfigJson = renderConfigJson,
        };
        job.AddDomainEvent(new RenderJobCreatedEvent(job.Id, projectId));
        return job;
    }

    public void Start()
    {
        Status = RenderStatus.BeatAnalysis;
        StartedAt = DateTime.UtcNow;
        MarkUpdated();
    }

    public void UpdateProgress(RenderStatus status, int progress)
    {
        Status = status;
        Progress = Math.Clamp(progress, 0, 100);
        MarkUpdated();
    }

    public void Complete(string outputKey)
    {
        Status = RenderStatus.Completed;
        Progress = 100;
        OutputKey = outputKey;
        CompletedAt = DateTime.UtcNow;
        MarkUpdated();
        AddDomainEvent(new RenderJobCompletedEvent(Id, ProjectId, outputKey));
    }

    public void Fail(string errorMessage)
    {
        Status = RenderStatus.Failed;
        ErrorMessage = errorMessage;
        CompletedAt = DateTime.UtcNow;
        MarkUpdated();
    }
}
