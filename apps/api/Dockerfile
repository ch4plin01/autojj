FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src

# Restore (layer cache)
COPY ["src/AutoJJ.API/AutoJJ.API.csproj", "src/AutoJJ.API/"]
COPY ["src/AutoJJ.Application/AutoJJ.Application.csproj", "src/AutoJJ.Application/"]
COPY ["src/AutoJJ.Domain/AutoJJ.Domain.csproj", "src/AutoJJ.Domain/"]
COPY ["src/AutoJJ.Infrastructure/AutoJJ.Infrastructure.csproj", "src/AutoJJ.Infrastructure/"]
RUN dotnet restore "src/AutoJJ.API/AutoJJ.API.csproj"

COPY . .
RUN dotnet publish "src/AutoJJ.API/AutoJJ.API.csproj" -c Release -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:9.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish .
EXPOSE 8080
ENTRYPOINT ["dotnet", "AutoJJ.API.dll"]
